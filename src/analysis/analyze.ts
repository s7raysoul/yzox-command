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
   * Le tri s'est arrêté avant d'avoir tout trié : à l'heure (« temps », src/jobs/budget-collecte.ts), ou parce que la base
   * était occupée et n'a pas pu réserver les avis suivants (« base »). restants : les avis de ces sources encore sans analyse
   * (au moins), repris au tri suivant.
   */
  arrete?: "temps" | "base";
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
  try {
    let query = supabase.from("projects_to_analyze").select("id", { count: "exact", head: true });
    if (sources) query = query.in("source", sources);
    const { count, error } = await query;
    return error || count == null ? auMoins : Math.max(count, auMoins);
  } catch {
    return auMoins;
  }
}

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
};

/** Ce que les tests remplacent : la base, l'IA (jamais appelée en essai), l'horloge. */
export type DependancesDuTri = {
  supabase?: Admin;
  analyser?: (project: Project, options: { signal?: AbortSignal }) => ReturnType<typeof analyzeOne>;
  maintenant?: () => number;
};

/**
 * Le tri par l'IA.
 *
 * Chemin de la réservation : chaque avis est réservé pour cette tâche (analyse_reserver, migration 20261127100000) juste
 * avant l'appel à l'IA, par lots de LOT_RESERVE ; deux collectes qui trient en même temps se partagent les avis, aucun n'est
 * envoyé (ni payé) deux fois. Seuls les avis que la réservation a rendus partent à l'IA. Une tâche reçoit chaque avis une fois
 * au plus : un avis dont l'appel a échoué est repris au passage suivant. À la fin (fini, à court de temps ou en échec), la
 * tâche rend ce qu'elle a reçu (analyse_rendre) ; sinon les réservations expirent seules après 15 minutes. Une base occupée
 * (55P03) : un nouvel essai, puis le tri s'arrête (les avis restent pour la collecte suivante). Toute autre erreur de la base
 * lève, comme avant.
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
   * Réserve au plus n avis pour cette tâche. « absente » : la base ne connaît pas la fonction (premier appel seulement) ;
   * « occupee » : 55P03 deux fois de suite, rien n'est réservé. Toute autre erreur lève.
   */
  async function reserver(n: number, premier: boolean): Promise<Project[] | "absente" | "occupee"> {
    for (let essai = 1; essai <= 2; essai++) {
      const { data, error } = await supabase.rpc("analyse_reserver", { p_tache: tache, p_limite: n, ...(sources ? { p_sources: sources } : {}) });
      if (!error) return (data ?? []) as Project[];
      if (premier && reservationAbsente(error)) return "absente";
      if (error.code !== BASE_OCCUPEE) throw new Error(error.message);
      log(essai === 1 ? "réservation des avis : la base est occupée, nouvel essai" : "réservation des avis : la base est encore occupée, le tri s'arrête");
    }
    return "occupee";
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

  // Les avis reçus par ce passage (rendus à la fin), ceux pas encore envoyés, et ce qui arrête le passage.
  const recus: string[] = [];
  const file: Project[] = [];
  // Ce qui arrête le passage (lu après les appels : un objet, pas des variables que les appels changent en route).
  const arret = { arrete: undefined as AnalysisSummary["arrete"], erreur: null as unknown };
  // Plus rien à réserver : la limite atteinte, la source vidée, la base occupée, une erreur, ou trop d'échecs de suite.
  let plusRien = false;
  // Des appels de suite sans aucune analyse (API indisponible…) : au bout d'un lot entier, on s'arrête plutôt que de vider la
  // source en échecs (l'ancien chemin s'arrêtait de même après un lot sans aucune analyse).
  let echecsDeSuite = 0;
  let enregistres = 0;

  const recevoir = (lot: Project[], n: number) => {
    recus.push(...lot.map((p) => p.id));
    file.push(...lot);
    if (lot.length < n) plusRien = true;
  };
  if (premier === "occupee") {
    arret.arrete = "base";
    plusRien = true;
  } else {
    recevoir(premier, Math.min(LOT_RESERVE, limit));
  }
  if (recus.length > 0) log(`${recus.length} projets réservés pour l'analyse avec ${MODEL}`);

  // Une seule réservation à la fois : le premier appel à l'IA qui trouve la file vide la remplit, les autres l'attendent.
  let prise: Promise<void> | null = null;
  async function reserverLaSuite() {
    const n = Math.min(LOT_RESERVE, limit - recus.length);
    if (n <= 0 || echecsDeSuite >= LOT_RESERVE) {
      plusRien = true;
      return;
    }
    // L'heure passée : rien de plus n'est réservé (les appels s'arrêtent d'eux-mêmes).
    if (plusLeTemps() || signal?.aborted) return;
    try {
      const lot = await reserver(n, false);
      if (lot === "occupee") {
        arret.arrete ??= "base";
        plusRien = true;
        return;
      }
      // Jamais rendu après le premier appel (reserver lève alors) : seulement pour les types.
      if (lot === "absente") throw new Error("analyse_reserver introuvable en cours de tri.");
      recevoir(lot, n);
    } catch (e) {
      arret.erreur = e;
      plusRien = true;
    }
  }
  const laSuite = () => (prise ??= reserverLaSuite().finally(() => (prise = null)));

  async function appels() {
    for (;;) {
      if (plusLeTemps() || signal?.aborted) {
        arret.arrete ??= "temps";
        return;
      }
      if (arret.erreur || echecsDeSuite >= LOT_RESERVE) return;
      const project = file.shift();
      if (!project) {
        if (plusRien) return;
        await laSuite();
        continue;
      }
      const issue = await trierUnAvis(project);
      if (issue === "analyse") echecsDeSuite = 0;
      else echecsDeSuite++;
      if (issue !== "echec") enregistres++;
      else if (signal?.aborted) {
        arret.arrete ??= "temps";
        return;
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, appels));
  } finally {
    // Ce que ce passage a reçu, rendu tout de suite : les avis pas triés se reprennent sans attendre l'expiration. Seulement les
    // siens (jamais ceux d'une autre exécution de la même tâche, encore en route) ; une erreur ici se note au journal.
    if (recus.length > 0) {
      try {
        const { error } = await supabase.rpc("analyse_rendre", { p_tache: tache, p_projets: recus });
        if (error) console.error("Tri : réservations non rendues (elles expirent seules après 15 minutes)", { tache, code: error.code ?? null });
      } catch (e) {
        console.error("Tri : réservations non rendues (elles expirent seules après 15 minutes)", { tache, message: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  if (arret.erreur) throw arret.erreur;

  const arrete = arret.arrete;
  if (arrete) {
    summary.arrete = arrete;
    summary.restants = await compterLesRestants(supabase, sources, recus.length - enregistres);
    log(
      arrete === "temps"
        ? `temps du tri écoulé : ${summary.restants} projets repris au prochain passage`
        : `base occupée : ${summary.restants} projets repris au prochain passage`,
    );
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
