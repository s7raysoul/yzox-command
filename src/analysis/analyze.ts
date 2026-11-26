import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { CFC_CODES, OUTPUT_SCHEMA, SYSTEM_PROMPT, describeProject, mergeDuplicateTrades, type Analysis } from "./prompt";

// Modèle par défaut : Claude Opus 5.5. ANALYSIS_MODEL permet d'en choisir un autre (ex. claude-haiku-5-5).
export const MODEL = process.env.ANALYSIS_MODEL || "claude-opus-5-5";
const CONCURRENCY = 5;
/** L'ancien chemin (vue projects_to_analyze) : les avis se lisent par 500. */
const BATCH = 500;
/**
 * Le chemin de la réservation (analyse_reserver) : les avis se réservent par 25 (5 appels en parallèle, 5 fois), juste avant
 * d'être envoyés à l'IA : une autre collecte qui trie en même temps prend les suivants, jamais les mêmes.
 */
export const LOT_RESERVE = 25;

// Prix publics par million de tokens (entrée, sortie), pour estimer le coût d'un passage.
export const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

type Project = Tables<"projects">;
type Admin = SupabaseClient<Database>;

export type AnalysisSummary = {
  analyzed: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number | null;
  /**
   * Le tri s'est arrêté avant d'avoir tout trié : à l'heure (« temps », src/jobs/budget-collecte.ts) ; la base n'a pas pu
   * réserver les avis suivants (« base » : occupée, ou une erreur après la première prise) ; le service d'IA n'a rien rendu sur
   * un lot entier d'appels de suite (« ia ») ; l'heure atteinte alors qu'une autre collecte tenait encore des avis de la source
   * (« autre », collecte d'un lot seulement). restants : les avis de ces sources encore sans analyse (au moins) ; pour
   * « autre », ceux encore tenus par l'autre collecte.
   */
  arrete?: "temps" | "base" | "ia" | "autre";
  restants?: number;
  /**
   * Le chemin du passage : « reservation », les avis réservés par lots avant l'appel à l'IA (analyse_reserver) ; « ancien », la
   * vue projects_to_analyze, quand la base ne connaît pas encore la réservation (migration 20261127100000 pas en place).
   */
  chemin?: "reservation" | "ancien";
  /** Ancien chemin seulement : une autre collecte trie déjà ces sources (options.ceder) ; rien n'a été trié. */
  cede?: true;
};

/** Un appel à l'IA pour un projet ; n'écrit rien. Une réponse refusée ou incomplète revient avec error ; une panne lève. */
export async function analyzeOne(client: Anthropic, project: Project, { signal }: { signal?: AbortSignal } = {}) {
  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const fallback = MODEL.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: describeProject(project) }],
    output_config: { effort: "low", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    ...fallback,
  }, signal ? { signal } : undefined);

  // input_tokens n'inclut pas la part du prompt écrite ou lue en cache : on les compte à part pour le coût.
  const usage = {
    input: response.usage.input_tokens,
    cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
    cacheRead: response.usage.cache_read_input_tokens ?? 0,
    output: response.usage.output_tokens,
  };
  if (response.stop_reason === "refusal") {
    return { error: "Analyse refusée par le modèle", usage, model: response.model };
  }
  const text = response.content.find((b) => b.type === "text");
  if (!text || text.type !== "text" || response.stop_reason === "max_tokens") {
    return { error: `Réponse incomplète (${response.stop_reason})`, usage, model: response.model };
  }
  const analysis = JSON.parse(text.text) as Analysis;
  analysis.trades = mergeDuplicateTrades(analysis.trades.filter((t) => CFC_CODES.includes(t.cfc)));
  return { analysis, usage, model: response.model };
}

/**
 * L'erreur dit-elle que la base ne connaît pas analyse_reserver ? PGRST202 (PostgREST : pas encore en base, ou sa liste de
 * fonctions pas encore relue) ; 42883 seulement quand c'est analyse_reserver elle-même qui manque (le même code sort quand une
 * fonction qu'elle appelle a disparu : une vraie panne, pas un repli). Même prudence que pastilleAbsente.
 */
export function reservationAbsente(erreur: unknown): boolean {
  if (!erreur || typeof erreur !== "object") return false;
  const { code, message } = erreur as { code?: unknown; message?: unknown };
  if (code === "PGRST202") return true;
  return code === "42883" && typeof message === "string" && /\banalyse_reserver\s*\(/i.test(message);
}

/**
 * Un tri arrêté en route (chemin de la réservation) : combien d'avis de ces sources restent sans analyse, pour le résultat
 * (« N avis pas encore triés »). Les avis se réservent par petits lots : ceux reçus et pas triés n'en sont qu'une partie. Une
 * lecture de table, légère, seulement quand le tri s'arrête ; manquée, le nombre reçu et pas trié (au moins).
 */
async function compterLesRestants(supabase: Admin, sources: string[] | undefined, auMoins: number): Promise<number> {
  const compte = await compterSansAnalyse(supabase, sources);
  return compte === null ? auMoins : Math.max(compte, auMoins);
}

/**
 * Combien d'avis de ces sources sont encore sans analyse (la vue, un compte seulement), hors les identifiants `sauf` ; null si
 * la lecture échoue.
 */
async function compterSansAnalyse(supabase: Admin, sources: string[] | undefined, sauf: readonly string[] = []): Promise<number | null> {
  try {
    let query = supabase.from("projects_to_analyze").select("id", { count: "exact", head: true });
    if (sources) query = query.in("source", sources);
    if (sauf.length > 0) query = query.not("id", "in", `(${sauf.join(",")})`);
    const { count, error } = await query;
    return error || count == null ? null : count;
  } catch {
    return null;
  }
}

/** Collecte d'un lot : l'attente avant de reprendre les avis qu'une autre collecte tenait encore, et le nombre de tours au plus. */
export const ATTENTE_DES_AUTRES_MS = 25_000;
export const TOURS_D_ATTENTE_MAX = 40;
/** Jusqu'à ce nombre d'échecs propres, le compte qui retient la collecte les écarte un par un (filtre « not in » de l'adresse). */
export const EXCLUS_COMPTES_EXACTEMENT = 100;

export const PRISE_EN_ECHEC_AU_JOURNAL = "Tri : une prise d'avis a échoué, le tri s'arrête avec ce qui est déjà trié";
export const RENDU_EN_ECHEC_AU_JOURNAL = "Tri : réservations non rendues (elles expirent seules après 15 minutes)";

/** Erreur de la base : un autre appel de réservation l'a retenue plus de 5 secondes, rien n'a été réservé (lock_timeout). */
const BASE_OCCUPEE = "55P03";

export const RESERVATION_ABSENTE_AU_JOURNAL =
  "Tri : la base ne connaît pas encore la réservation des avis (analyse_reserver) : ce passage prend l'ancien chemin (vue projects_to_analyze).";

/** Analyse les projets qui n'ont encore jamais été analysés, du plus récent au plus ancien. */
// sources : limite l'analyse à certaines sources (une tâche de collecte par source analyse seulement ses projets).
// debutMax : après cet instant (millisecondes), aucun nouvel avis n'est envoyé à l'IA ; fin : un appel encore en cours est
// interrompu (rien n'est enregistré pour lui, il est repris au tri suivant). Sans eux (pnpm analyze), aucune limite.
// tache : l'identifiant de la tâche qui réserve les avis (jobs.id ; pour pnpm analyze, un identifiant par passage ; tiré au
// hasard s'il manque). ceder : sur l'ancien chemin seulement (la base sans réservation), demandé avant tout tri ; vrai, une
// autre collecte trie déjà ces sources, et ce passage ne trie rien (uneAutreCollecteTrie, src/jobs/run.ts).
type Options = {
  limit?: number;
  log?: (message: string) => void;
  sources?: string[];
  debutMax?: number;
  fin?: number;
  tache?: string;
  ceder?: () => Promise<boolean>;
  /** Collecte d'un lot (marque daily) : ne pas finir tant qu'une autre tâche tient encore des avis de la source. */
  attendreLesAutres?: boolean;
};

/** Ce que les tests remplacent : la base, l'IA (jamais appelée en essai), l'horloge. */
export type DependancesDuTri = {
  supabase?: Admin;
  analyser?: (project: Project, options: { signal?: AbortSignal }) => ReturnType<typeof analyzeOne>;
  maintenant?: () => number;
  /** L'attente entre deux prises quand une autre collecte tient encore des avis (les tests n'attendent pas). */
  attendre?: (ms: number) => Promise<void>;
};

/**
 * Le tri par l'IA.
 *
 * Chemin de la réservation : chaque avis est réservé pour cette tâche (analyse_reserver, migration 20261127100000) juste
 * avant l'appel à l'IA, par lots de LOT_RESERVE ; deux collectes qui trient en même temps se partagent les avis, aucun n'est
 * envoyé (ni payé) deux fois. Seuls les avis que la réservation a rendus partent à l'IA.
 *   1. La boucle principale : jusqu'à la limite, la source vidée ou l'heure.
 *   2. Le rattrapage, une fois : les avis en échec (rien d'enregistré) sont rendus, repris par une seule prise et retentés.
 *   3. Collecte d'un lot seulement (attendreLesAutres) : tant qu'une autre tâche tient des avis de la source, attente et
 *      nouvelle prise, jusqu'à l'heure du dernier envoi.
 * À la fin (fini, à court de temps ou en échec), la tâche rend tout ce qu'elle a reçu, et seulement cela (analyse_rendre) ;
 * sinon les réservations expirent seules après 15 minutes. La première prise lève sur une erreur de la base (sauf 55P03 :
 * un nouvel essai) ; après elle, toute erreur de prise arrête le tri proprement (« base ») avec ce qui est déjà trié.
 *
 * Ancien chemin : quand la base ne connaît pas encore analyse_reserver (première réponse PGRST202, ou 42883 qui la nomme),
 * tout le passage lit la vue projects_to_analyze comme avant, après avoir demandé `ceder`.
 */
export async function analyzePending(options: Options = {}, deps: DependancesDuTri = {}): Promise<AnalysisSummary> {
  const { limit = 200, log = () => {}, sources, debutMax, fin, ceder } = options;
  const tache = options.tache ?? randomUUID();
  const supabase = deps.supabase ?? createAdminClient();
  const maintenant = deps.maintenant ?? Date.now;
  const analyser =
    deps.analyser ??
    (() => {
      const client = new Anthropic({ maxRetries: 4 });
      return (project: Project, o: { signal?: AbortSignal }) => analyzeOne(client, project, o);
    })();
  // Une seule minuterie pour tous les appels : à `fin`, ceux qui tournent encore s'arrêtent.
  const signal = fin === undefined ? undefined : AbortSignal.timeout(Math.max(0, fin - maintenant()));
  const plusLeTemps = () => debutMax !== undefined && maintenant() >= debutMax;

  const summary: AnalysisSummary = { analyzed: 0, failed: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: null };
  // Équivalent en tokens d'entrée plein tarif : écriture en cache ×1,25, lecture ×0,1.
  let billedInput = 0;

  const finir = (): AnalysisSummary => {
    const price = PRICES[MODEL];
    if (price) summary.estimatedCostUsd = (billedInput * price[0] + summary.outputTokens * price[1]) / 1_000_000;
    return summary;
  };

  /** Un avis : l'appel à l'IA, puis son analyse (ou le refus) enregistrée. « echec » : rien d'enregistré, repris plus tard. */
  async function trierUnAvis(project: Project): Promise<"analyse" | "refus" | "echec"> {
    try {
      const result = await analyser(project, { signal });
      const { input, cacheWrite, cacheRead, output } = result.usage;
      summary.inputTokens += input + cacheWrite + cacheRead;
      summary.outputTokens += output;
      billedInput += input + cacheWrite * 1.25 + cacheRead * 0.1;
      const row = result.analysis
        ? { ...result.analysis, trades: result.analysis.trades, error: null }
        : { error: result.error };
      const { error: saveError } = await supabase.from("project_analyses").upsert({
        project_id: project.id,
        model: result.model,
        input_tokens: result.usage.input + result.usage.cacheWrite + result.usage.cacheRead,
        output_tokens: result.usage.output,
        ...row,
      });
      if (saveError) throw new Error(saveError.message);
      if (result.analysis) summary.analyzed++;
      else summary.failed++;
      return result.analysis ? "analyse" : "refus";
    } catch (e) {
      // Erreur réseau ou API, ou appel interrompu à l'heure : rien n'est enregistré, le projet sera repris au prochain passage.
      summary.failed++;
      log(`échec pour ${project.source}/${project.source_ref} : ${e instanceof Error ? e.message : e}`);
      return "echec";
    } finally {
      if ((summary.analyzed + summary.failed) % 25 === 0) log(`${summary.analyzed + summary.failed} traités`);
    }
  }

  if (limit <= 0) return finir();

  /**
   * Réserve au plus n avis pour cette tâche. « absente » : la base ne connaît pas la fonction (première prise seulement) ;
   * « arret » : rien n'est réservé et le tri s'arrête (55P03 deux fois de suite ; ou, après la première prise, toute autre
   * erreur : le tri garde ce qu'il a déjà fait, le code va au journal). La première prise lève sur toute autre erreur.
   */
  async function reserver(n: number, premier: boolean): Promise<Project[] | "absente" | "arret"> {
    for (let essai = 1; essai <= 2; essai++) {
      let reponse: { data: unknown; error: { code?: string; message: string } | null };
      try {
        reponse = await supabase.rpc("analyse_reserver", { p_tache: tache, p_limite: n, ...(sources ? { p_sources: sources } : {}) });
      } catch (e) {
        if (premier) throw e;
        console.error(PRISE_EN_ECHEC_AU_JOURNAL, { tache, code: null, message: e instanceof Error ? e.message : String(e) });
        return "arret";
      }
      const { data, error } = reponse;
      if (!error) return (data ?? []) as Project[];
      if (premier && reservationAbsente(error)) return "absente";
      if (error.code === BASE_OCCUPEE) {
        log(essai === 1 ? "réservation des avis : la base est occupée, nouvel essai" : "réservation des avis : la base est encore occupée, le tri s'arrête");
        continue;
      }
      if (premier) throw new Error(error.message);
      console.error(PRISE_EN_ECHEC_AU_JOURNAL, { tache, code: error.code ?? null });
      return "arret";
    }
    return "arret";
  }

  const premier = await reserver(Math.min(LOT_RESERVE, limit), true);
  if (premier === "absente") {
    console.warn(RESERVATION_ABSENTE_AU_JOURNAL);
    log(RESERVATION_ABSENTE_AU_JOURNAL);
    summary.chemin = "ancien";
    if (ceder && (await ceder())) {
      summary.cede = true;
      return summary;
    }
    await parLaVue();
    return finir();
  }
  summary.chemin = "reservation";

  // Tout ce que ce passage a reçu de la réservation (et lui seul : rendu à la fin), les avis reçus pour être envoyés (comptés
  // dans la limite), ceux pas encore envoyés, ceux enregistrés, ceux en échec (rien d'enregistré) et ceux à ne plus envoyer dans
  // ce passage (en échec après le rattrapage : pour la collecte suivante).
  const recus = new Set<string>();
  const envoyesUneFois = new Set<string>();
  const file: Project[] = [];
  const enregistres = new Set<string>();
  const enEchec = new Set<string>();
  const exclus = new Set<string>();
  // Ce qui arrête le passage (lu après les appels : un objet, pas des variables que les appels changent en route).
  const arret: { arrete: AnalysisSummary["arrete"]; restants?: number } = { arrete: undefined };
  // Plus rien à réserver dans la boucle principale : la limite atteinte, la source vidée (videe), la base, ou l'IA.
  let plusRien = false;
  let videe = false;
  // Des appels de suite sans rien d'enregistré (API indisponible…) : au bout d'un lot entier, on s'arrête et on le dit plutôt
  // que de vider la source en échecs. Un refus de l'IA, enregistré, n'en est pas un.
  let echecsDeSuite = 0;

  /**
   * Rend à la base des avis que ce passage tient (null : tout ce qu'il tient encore) et les retire de ce qu'il tient : un avis
   * rendu en route (un échec avant son nouvel essai, un avis en trop d'une prise) peut être pris par une autre exécution de la
   * même tâche ; ni la fin de ce passage ni un second rendu du même avis (un échec que le rattrapage n'a pas repris, parce que
   * l'autre le tient) ne doivent effacer sa réservation pendant que l'autre l'envoie : on ne rend jamais ce qu'on ne tient
   * plus. Une erreur ici se note au journal (les réservations expirent seules après 15 minutes).
   */
  async function rendre(ids: readonly string[] | null) {
    const liste = ids ? ids.filter((id) => recus.has(id)) : [...recus];
    if (liste.length === 0) return;
    for (const id of liste) recus.delete(id);
    try {
      const { error } = await supabase.rpc("analyse_rendre", { p_tache: tache, p_projets: liste });
      if (error) console.error(RENDU_EN_ECHEC_AU_JOURNAL, { tache, code: error.code ?? null });
    } catch (e) {
      console.error(RENDU_EN_ECHEC_AU_JOURNAL, { tache, message: e instanceof Error ? e.message : String(e) });
    }
  }

  /**
   * Une prise de `demandes` avis, dont au plus `n` sont gardés pour être envoyés : ceux à ne plus envoyer dans ce passage (ses
   * propres échecs, souvent les plus récents, rendus en premier par la réservation) et ce qui dépasse `n` (la limite totale)
   * sont rendus tout de suite. videe : la prise a rendu moins que demandé, plus rien de libre dans la source.
   */
  async function accueillir(lot: Project[], demandes: number, n: number) {
    for (const p of lot) recus.add(p.id);
    const gardes = lot.filter((p) => !exclus.has(p.id)).slice(0, n);
    const ids = new Set(gardes.map((p) => p.id));
    // Comptés dans la limite une fois chacun, quand ils sont gardés pour être envoyés.
    for (const p of gardes) envoyesUneFois.add(p.id);
    await rendre(lot.filter((p) => !ids.has(p.id)).map((p) => p.id));
    return { lot: gardes, videe: lot.length < demandes };
  }

  /** Une prise après la première, pour n avis à envoyer ; null : le tri s'arrête (« base »). */
  async function prendre(n: number): Promise<{ lot: Project[]; videe: boolean } | null> {
    const demandes = Math.min(1000, exclus.size + n);
    const lot = await reserver(demandes, false);
    if (lot === "arret" || lot === "absente") {
      arret.arrete ??= "base";
      return null;
    }
    return accueillir(lot, demandes, n);
  }

  if (premier === "arret") {
    arret.arrete = "base";
    plusRien = true;
  } else {
    const n = Math.min(LOT_RESERVE, limit);
    const r = await accueillir(premier, n, n);
    file.push(...r.lot);
    if (r.videe) plusRien = videe = true;
  }
  if (recus.size > 0) log(`${recus.size} projets réservés pour l'analyse avec ${MODEL}`);

  // Boucle principale : une seule prise à la fois ; le premier appel à l'IA qui trouve la file vide la remplit.
  let prise: Promise<void> | null = null;
  async function reserverLaSuite() {
    const n = Math.min(LOT_RESERVE, limit - envoyesUneFois.size);
    if (n <= 0) {
      plusRien = true;
      return;
    }
    // L'heure passée : rien de plus n'est réservé (les appels s'arrêtent d'eux-mêmes).
    if (plusLeTemps() || signal?.aborted) return;
    const r = await prendre(n);
    if (!r) {
      plusRien = true;
      return;
    }
    file.push(...r.lot);
    if (r.videe) plusRien = videe = true;
  }
  const laSuite = () => (prise ??= reserverLaSuite().finally(() => (prise = null)));

  /** Un des cinq appels à l'IA en parallèle ; remplir : la file se remplit par de nouvelles prises (boucle principale). */
  async function appels(remplir: boolean) {
    for (;;) {
      if (plusLeTemps() || signal?.aborted) {
        arret.arrete ??= "temps";
        return;
      }
      if (arret.arrete === "ia") return;
      const project = file.shift();
      if (!project) {
        if (!remplir || plusRien) return;
        await laSuite();
        continue;
      }
      const issue = await trierUnAvis(project);
      if (issue !== "echec") {
        echecsDeSuite = 0;
        enEchec.delete(project.id);
        enregistres.add(project.id);
        continue;
      }
      enEchec.add(project.id);
      if (signal?.aborted) {
        arret.arrete ??= "temps";
        return;
      }
      if (++echecsDeSuite >= LOT_RESERVE) {
        arret.arrete ??= "ia";
        plusRien = true;
        return;
      }
    }
  }
  const envoyer = (remplir: boolean) => Promise.all(Array.from({ length: CONCURRENCY }, () => appels(remplir)));

  /** Les avis en échec ne sont plus envoyés dans ce passage : rendus tout de suite, ils attendent la collecte suivante. */
  async function exclureLesEchecs() {
    const ids = [...enEchec];
    enEchec.clear();
    for (const id of ids) exclus.add(id);
    await rendre(ids);
  }

  /**
   * Le rattrapage, une fois par passage : s'il reste du temps, les avis en échec sont rendus, repris par une seule prise et
   * retentés. Ce que cette prise rend d'autre (un avis neuf devant eux dans l'ordre) est rendu aussitôt, sans être envoyé.
   * Elle demande ses échecs plus un lot de marge : les avis neufs libres devant eux dans l'ordre (rendus par une autre tâche,
   * ou arrivés entre-temps) ne les évincent qu'au-delà de cette marge ; aucun « exclu » à ce moment (le rattrapage précède).
   * Une prise en échec ici : pas de rattrapage, les avis attendent la collecte suivante (comme sans rattrapage).
   */
  async function rattraper() {
    const aRetenter = [...enEchec];
    if (aRetenter.length === 0 || plusLeTemps() || signal?.aborted) return;
    log(`${aRetenter.length} projets en échec : un nouvel essai`);
    await rendre(aRetenter);
    const lot = await reserver(Math.min(1000, aRetenter.length + LOT_RESERVE), false);
    if (lot === "arret" || lot === "absente") return;
    for (const p of lot) recus.add(p.id);
    const voulus = lot.filter((p) => enEchec.has(p.id));
    await rendre(lot.filter((p) => !enEchec.has(p.id)).map((p) => p.id));
    // Comptés en échec une première fois : comptés de nouveau selon ce nouvel essai.
    summary.failed -= voulus.length;
    file.push(...voulus);
    echecsDeSuite = 0;
    await envoyer(false);
  }

  /**
   * Une collecte d'un lot (le matin, ou « Lancer la collecte ») ne finit pas « complète » tant qu'une autre tâche tient encore
   * des avis de sa source : l'alerte et le contrôle des notes du lot partent quand elle finit. La source vidée, elle compte ce
   * qui reste sans analyse (hors ses propres échecs) ; s'il en reste, elle attend ATTENTE_DES_AUTRES_MS, reprend ce qui s'est
   * libéré, et recommence, jusqu'à ce qu'il n'en reste plus ou que l'heure du dernier envoi approche (jamais d'attente qui la
   * dépasse). L'heure atteinte, le résultat le dit (« autre », restants). Au plus TOURS_D_ATTENTE_MAX tours. Un avis repris
   * ici qui échoue n'est pas retenté (le rattrapage est déjà passé) : il attend la collecte suivante.
   */
  /**
   * Ce qui retient la collecte : les avis de sa source encore sans analyse, sauf ses propres échecs (rendus, pour la collecte
   * suivante). Compté exactement (la vue sans ces identifiants) tant qu'ils sont peu nombreux ; au-delà, la vue moins leur
   * nombre (trop bas d'autant qu'une autre tâche en a trié). null : le compte a échoué.
   */
  async function compterCeQuiRetient(): Promise<number | null> {
    if (exclus.size <= EXCLUS_COMPTES_EXACTEMENT) return compterSansAnalyse(supabase, sources, [...exclus]);
    const compte = await compterSansAnalyse(supabase, sources);
    return compte === null ? null : Math.max(0, compte - exclus.size);
  }

  async function attendreLesAutres() {
    if (debutMax === undefined) return;
    const attendre = deps.attendre ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    for (let tour = 0; ; tour++) {
      const reste = await compterCeQuiRetient();
      // Le compte illisible : on ne sait pas si une autre collecte tient encore des avis ; ne pas finir « complète » en silence.
      if (reste === null) {
        arret.arrete = "base";
        return;
      }
      if (reste === 0) return;
      // Le plafond des tours : comme l'heure atteinte.
      if (tour >= TOURS_D_ATTENTE_MAX) {
        arret.arrete = "autre";
        arret.restants = reste;
        return;
      }
      const n = Math.min(LOT_RESERVE, limit - envoyesUneFois.size);
      // La limite totale atteinte : fini comme dans la boucle principale quand elle l'atteint (sans arrêt dit : la limite est
      // celle du passage, le reste va à la collecte suivante).
      if (n <= 0) return;
      if (maintenant() + ATTENTE_DES_AUTRES_MS >= debutMax) {
        arret.arrete = "autre";
        arret.restants = reste;
        return;
      }
      log(`${reste} projets encore tenus par une autre collecte : nouvel essai dans ${ATTENTE_DES_AUTRES_MS / 1000} s`);
      await attendre(ATTENTE_DES_AUTRES_MS);
      if (plusLeTemps() || signal?.aborted) {
        arret.arrete = "autre";
        arret.restants = reste;
        return;
      }
      const r = await prendre(n);
      if (!r) return;
      file.push(...r.lot);
      await envoyer(false);
      if (arret.arrete) return;
      await exclureLesEchecs();
    }
  }

  try {
    await envoyer(true);
    if (!arret.arrete) await rattraper();
    if (!arret.arrete && options.attendreLesAutres && videe) {
      await exclureLesEchecs();
      await attendreLesAutres();
    }
  } finally {
    // Ce que ce passage tient encore, rendu tout de suite : les avis pas triés se reprennent sans attendre l'expiration.
    // Seulement ce qu'il tient (jamais un avis déjà rendu en route, qu'une autre exécution de la même tâche peut envoyer).
    await rendre(null);
  }

  const arrete = arret.arrete;
  if (arrete) {
    summary.arrete = arrete;
    summary.restants = arret.restants ?? (await compterLesRestants(supabase, sources, envoyesUneFois.size - enregistres.size));
    log(`tri arrêté (${arrete}) : ${summary.restants} projets repris au prochain passage`);
  }
  return finir();

  /** L'ancien chemin, tel qu'avant la réservation (vue projects_to_analyze, par lots de 500). */
  async function parLaVue(): Promise<void> {
    let arreteVue = false;
    let enregistresDuLot = 0;
    let projects: Project[] = [];
    let next = 0;

    async function worker() {
      while (next < projects.length) {
        if (plusLeTemps() || signal?.aborted) {
          arreteVue = true;
          return;
        }
        const project = projects[next++];
        const issue = await trierUnAvis(project);
        if (issue !== "echec") enregistresDuLot++;
        else if (signal?.aborted) arreteVue = true;
      }
    }

    // Par lots : la base ne renvoie pas plus de 1000 lignes par requête.
    let remaining = limit;
    while (remaining > 0) {
      let query = supabase
        .from("projects_to_analyze")
        .select("*")
        .order("published_on", { ascending: false, nullsFirst: false })
        .limit(Math.min(remaining, BATCH));
      if (sources) query = query.in("source", sources);
      const { data: pending, error } = await query;
      if (error) throw new Error(error.message);
      projects = (pending ?? []) as Project[];
      if (projects.length === 0) break;

      log(`${projects.length} projets à analyser avec ${MODEL}`);
      const before = summary.analyzed + summary.failed;
      const savedBefore = summary.analyzed;
      next = 0;
      enregistresDuLot = 0;
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      if (arreteVue) {
        // Les avis de ce lot sans analyse enregistrée : pas encore envoyés, ou interrompus. Repris au tri suivant.
        summary.arrete = "temps";
        summary.restants = projects.length - enregistresDuLot;
        log(`temps du tri écoulé : ${summary.restants} projets repris au prochain passage`);
        break;
      }
      remaining -= summary.analyzed + summary.failed - before;
      // Si rien n'a pu être enregistré (API indisponible…), on s'arrête plutôt que de reprendre les mêmes projets.
      if (summary.analyzed === savedBefore) break;
    }
  }
}
