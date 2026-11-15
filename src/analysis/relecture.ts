import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { Json, Tables, TablesInsert } from "@/lib/database.types";
import { CFC_PIERRE_NATURELLE } from "@/lib/referentiels";
import { createAdminClient } from "@/lib/supabase/admin";
import { MODEL, PRICES, analyzeOne } from "./analyze";
import { previewMatches, type AnalysisForMatch, type CompanyForMatch, type MatchPreview } from "./apercu";
import type { Analysis } from "./prompt";
import { analysisRowProblem, backupProblem, tradesProblem } from "./validation";

// Relecture ciblée : relance l'analyse de l'IA sur une liste précise de projets (identifiants). À blanc par défaut :
// rien n'est écrit, la commande montre avant → après. En écriture, dans l'ordre :
//   1. récapitulatif (base, mode, nombre, sauvegarde) et confirmation (une base distante demande de retaper son nom) ;
//   2. toutes les réponses de l'IA ; la première erreur arrête tout, rien n'est écrit ;
//   3. contrôle : l'aperçu doit retrouver la vue project_matches sur l'analyse en place, sinon rien n'est écrit ;
//   4. sauvegarde complète (ancienne ligne et ligne prévue de chaque projet), écrite avant la première écriture ;
//   5. écriture conditionnelle ligne par ligne (refus si la ligne a changé depuis sa lecture) ;
//   6. relecture de la vue et comparaison à la prévision.
// Aucun brouillon, aucun envoi : la commande lit projects, companies, project_matches, offer_drafts, project_contacts,
// project_company_triage, et n'écrit que project_analyses (les lignes demandées).
//
// Deux modes :
//   - complet : la nouvelle analyse remplace l'ancienne (résumé, champs, tous les métiers, date d'analyse neuve) ;
//   - ajout (--ajouter 281.6,282.4) : de la réponse de l'IA, seuls les codes cités sont retenus, ajoutés aux métiers déjà
//     notés ; tout le reste de la ligne (résumé, modèle, date…) reste tel quel. La raison d'un métier ajouté est celle de
//     l'IA, sans mention ajoutée (le patron la lit à l'écran ; la trace est dans la sauvegarde). Un projet où l'IA ne
//     note aucun de ces codes n'est pas touché. Ajouter un
//     métier ne peut faire perdre un chantier à aucune entreprise (vérifié avant d'écrire).

type Project = Tables<"projects">;
type AnalysisRow = Tables<"project_analyses">;
type SavedRow = Omit<AnalysisRow, "cle_resume">;
type Trade = Analysis["trades"][number];
export type Mode = "complet" | "ajout";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONCURRENCY = 3;
const CHUNK = 100;
export const MAX_PROJECTS = 500;

export type Sauvegarde = {
  version: 3;
  mode: Mode;
  creeLe: string;
  base: string;
  modele: string;
  /** ancienne : la ligne avant la relecture (null : pas d'analyse). prevue : ce que la relecture écrit (null : pas touché). */
  projets: { project_id: string; ancienne: SavedRow | null; prevue: { analyzed_at: string; trades: Json } | null }[];
};

/** Identifiants d'une liste (virgules, espaces, retours à la ligne ; « # » commente la fin d'une ligne), sans doublon. */
export function parseIds(text: string): { ids: string[]; invalid: string[] } {
  const tokens = text
    .split("\n")
    .map((line) => line.replace(/#.*$/, ""))
    .join(" ")
    .split(/[\s,;]+/)
    .filter(Boolean);
  const ids = [...new Set(tokens.filter((t) => UUID.test(t)).map((t) => t.toLowerCase()))];
  return { ids, invalid: tokens.filter((t) => !UUID.test(t)) };
}

/** Le fichier de sauvegarde doit être hors du dépôt (jamais commité par erreur). */
export function isOutside(path: string, repoRoot: string): boolean {
  const rel = relative(resolve(repoRoot), resolve(path));
  return rel.startsWith("..") || isAbsolute(rel);
}

/** Fiches à essayer dans l'aperçu à blanc : « Plâtrerie=271,285,283.2 » (nom court ou nom complet). */
export function parseFicheOverride(text: string): { company: string; codes: string[] } | null {
  const m = /^([^=]+)=(.*)$/.exec(text);
  if (!m) return null;
  const codes = m[2].split(/[\s,;]+/).map((c) => c.trim()).filter(Boolean);
  return codes.length ? { company: m[1].trim(), codes } : null;
}

/** JSON comparé sans tenir compte de l'ordre des clés (la base range les clés d'un jsonb à sa façon). */
export function sameJson(a: unknown, b: unknown): boolean {
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])]))
        : v;
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}

/** Même instant (la base garde les microsecondes, JavaScript les millisecondes). */
export function sameInstant(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return a === b;
  return Date.parse(a) === Date.parse(b);
}

/** Mode ajout : les métiers de la réponse dont le code est cité et pas encore noté (le premier de chaque code), tels que
 *  l'IA les donne (raison comprise, sans mention ajoutée). */
export function tradesAAjouter(anciens: readonly { cfc: string }[], reponse: readonly Trade[], codes: readonly string[]): Trade[] {
  const deja = new Set(anciens.map((t) => t.cfc));
  const out: Trade[] = [];
  for (const t of reponse) {
    if (!codes.includes(t.cfc) || deja.has(t.cfc)) continue;
    deja.add(t.cfc);
    out.push({ cfc: t.cfc, confidence: t.confidence, reason: t.reason });
  }
  return out;
}

export type MatchDiff = {
  gagnes: MatchPreview[];
  perdus: MatchPreview[];
  changes: { company_id: string; avant: number; apres: number }[];
};

/** Entreprises qui gagnent, perdent un projet, ou dont le score change. */
export function diffMatches(avant: readonly MatchPreview[], apres: readonly MatchPreview[]): MatchDiff {
  const before = new Map(avant.map((m) => [m.company_id, m]));
  const after = new Map(apres.map((m) => [m.company_id, m]));
  return {
    gagnes: apres.filter((m) => !before.has(m.company_id)),
    perdus: avant.filter((m) => !after.has(m.company_id)),
    changes: apres
      .filter((m) => before.has(m.company_id) && before.get(m.company_id)!.score !== m.score)
      .map((m) => ({ company_id: m.company_id, avant: before.get(m.company_id)!.score, apres: m.score })),
  };
}

export function sameMatches(a: readonly MatchPreview[], b: readonly MatchPreview[]) {
  const key = (l: readonly MatchPreview[]) => l.map((m) => `${m.company_id}:${m.score}:${[...m.matched_cfc].sort().join("/")}`).sort().join("|");
  return key(a) === key(b);
}

function tradesOf(row: { trades: unknown } | null): Trade[] {
  return Array.isArray(row?.trades) ? (row.trades as Trade[]) : [];
}

export function formatTrades(trades: readonly { cfc: string; confidence: string }[]): string {
  if (trades.length === 0) return "(aucun métier)";
  return trades.map((t) => `${t.cfc} ${t.confidence}`).join(", ");
}

function companyName(companies: readonly CompanyForMatch[], id: string) {
  const c = companies.find((x) => x.id === id);
  return c?.short_name || c?.name || id;
}

function formatMatches(matches: readonly MatchPreview[], companies: readonly CompanyForMatch[]): string {
  if (matches.length === 0) return "aucune entreprise";
  return [...matches]
    .sort((a, b) => b.score - a.score || companyName(companies, a.company_id).localeCompare(companyName(companies, b.company_id)))
    .map((m) => `${companyName(companies, m.company_id)} (score ${m.score}, ${m.matched_cfc.join("/")})`)
    .join(", ");
}

/** Ce qu'une entreprise a déjà sur un chantier : brouillon ou offre, message commun, décision du Tri. */
type Engagements = Map<string, string[]>;
const engagementKey = (projectId: string, companyId: string) => `${projectId}:${companyId}`;

function formatDiff(projectId: string, d: MatchDiff, companies: readonly CompanyForMatch[], engagements: Engagements): string[] {
  const out: string[] = [];
  if (d.gagnes.length) out.push(`gagnent : ${formatMatches(d.gagnes, companies)}`);
  if (d.perdus.length) {
    out.push(`PERDENT : ${formatMatches(d.perdus, companies)}`);
    for (const m of d.perdus) {
      const e = engagements.get(engagementKey(projectId, m.company_id));
      if (e?.length) out.push(`  ⚠ ${companyName(companies, m.company_id)} a déjà sur ce chantier : ${e.join(" ; ")}`);
    }
  }
  for (const c of d.changes) out.push(`score : ${companyName(companies, c.company_id)} ${c.avant} → ${c.apres}`);
  return out.length ? out : ["aucune entreprise ne gagne ni ne perd ce projet"];
}

async function inChunks<T>(ids: string[], load: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await load(ids.slice(i, i + CHUNK))));
  return out;
}

/** Base et IA, remplaçables dans les tests (par défaut : la vraie base et le vrai appel à l'IA). */
export type Db = ReturnType<typeof createAdminClient>;
export type Deps = {
  db: Db;
  analyze: (project: Project) => ReturnType<typeof analyzeOne>;
};
function defaultDeps(): Deps {
  const client = new Anthropic({ maxRetries: 4 });
  return { db: createAdminClient(), analyze: (p) => analyzeOne(client, p) };
}

/**
 * Fiches à jour pour les faux-plafonds (décisions du patron du 15.11.2026), reconnues sans nom écrit en dur :
 *   - aucune entreprise active ne porte « 283 » (elle recevrait tous les faux-plafonds, bois compris) ;
 *   - une seule entreprise active porte 283.4 (bois), et c'est la charpente : elle porte aussi 214 ou 224 ;
 *   - la plâtrerie (chaque entreprise active qui porte 271) porte 283.1, 283.2, 283.3 et 283.5 ;
 *   - le carrelage (chaque entreprise active qui porte 281.6) porte 281.4 et 282.2 (pierre naturelle).
 * Renvoie le premier problème, sinon null.
 */
export function fichesPasAJour(companies: readonly Pick<CompanyForMatch, "is_active" | "cfc_codes" | "name" | "short_name">[]): string | null {
  const actives = companies.filter((c) => c.is_active);
  const nom = (c: (typeof actives)[number]) => c.short_name || c.name;
  const avec283 = actives.filter((c) => c.cfc_codes.includes("283"));
  if (avec283.length) return `${avec283.map(nom).join(", ")} porte encore « 283 » (elle recevrait aussi le bois)`;
  const bois = actives.filter((c) => c.cfc_codes.includes("283.4"));
  if (bois.length === 0) return "aucune entreprise active ne porte 283.4 (faux-plafonds en bois)";
  if (bois.length > 1) return `283.4 est porté par plusieurs entreprises (${bois.map(nom).join(", ")}) : seulement la charpente`;
  if (!bois[0].cfc_codes.some((c) => c === "214" || c === "224")) return `283.4 est porté par ${nom(bois[0])}, qui n'est pas la charpente (ni 214 ni 224)`;
  const platrerie = actives.filter((c) => c.cfc_codes.includes("271"));
  if (platrerie.length === 0) return "aucune entreprise active ne porte 271 (plâtrerie)";
  for (const c of platrerie) {
    const manque = ["283.1", "283.2", "283.3", "283.5"].filter((code) => !c.cfc_codes.includes(code));
    if (manque.length) return `${nom(c)} (271) ne porte pas ${manque.join(", ")}`;
  }
  // Le carrelage (chaque entreprise active qui porte 281.6) pose aussi la pierre naturelle (réponse du patron du 15.11.2026).
  const carrelage = actives.filter((c) => c.cfc_codes.includes("281.6"));
  if (carrelage.length === 0) return "aucune entreprise active ne porte 281.6 (carrelage)";
  for (const c of carrelage) {
    const manque = CFC_PIERRE_NATURELLE.filter((code) => !c.cfc_codes.includes(code));
    if (manque.length) return `${nom(c)} (281.6) ne porte pas ${manque.join(", ")} (pierre naturelle)`;
  }
  return null;
}

type Options = {
  ids: string[];
  ecrire: boolean;
  /** Obligatoire en écriture (aucun dossier par défaut). */
  sauvegardeDir: string | null;
  repoRoot: string;
  /** Mode ajout : codes à retenir de la réponse de l'IA. null : relecture complète. */
  ajouter: string[] | null;
  fiches?: { company: string; codes: string[] }[];
  /** Appelé en écriture avec le récapitulatif, avant tout appel à l'IA : false arrête tout. */
  confirmer?: (recap: string[]) => Promise<boolean>;
  /** Relecture complète en écriture : false laisse écrire même si les fiches ne sont pas à jour (--fiches-non-saisies). */
  verifierFiches?: boolean;
  log?: (message: string) => void;
  deps?: Deps;
};

/** Relance l'analyse des projets demandés. Renvoie le code de sortie (0 : tout va bien). */
export async function relire({
  ids,
  ecrire,
  sauvegardeDir,
  repoRoot,
  ajouter,
  fiches = [],
  confirmer,
  verifierFiches = true,
  log = console.log,
  deps,
}: Options): Promise<number> {
  const mode: Mode = ajouter ? "ajout" : "complet";
  if (ids.length === 0) {
    log("Aucun identifiant de projet.");
    return 1;
  }
  if (ids.length > MAX_PROJECTS) {
    log(`${ids.length} projets demandés : au plus ${MAX_PROJECTS} par passage.`);
    return 1;
  }
  if (ecrire && (!sauvegardeDir || !confirmer)) {
    log("Écriture refusée : il faut un dossier de sauvegarde et une confirmation.");
    return 1;
  }
  if (ecrire && fiches.length > 0) {
    log("--fiche ne sert qu'à l'aperçu à blanc : en écriture, la pertinence est relue dans la base.");
    return 1;
  }
  if (ecrire && !isOutside(sauvegardeDir!, repoRoot)) {
    log(`Le dossier de sauvegarde doit être hors du dépôt : ${sauvegardeDir}`);
    return 1;
  }

  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host;
  const { db: supabase, analyze } = deps ?? defaultDeps();
  log(`Base lue : ${host}`);

  const projects = await inChunks(ids, async (chunk) => {
    const { data, error } = await supabase.from("projects").select("*").in("id", chunk);
    if (error) throw new Error(error.message);
    return (data ?? []) as Project[];
  });
  const missing = ids.filter((id) => !projects.some((p) => p.id === id));
  if (missing.length > 0) {
    log(`Projets introuvables (rien n'est fait) : ${missing.join(", ")}`);
    return 1;
  }
  const byId = new Map(projects.map((p) => [p.id, p]));

  const readAnalyses = () =>
    inChunks(ids, async (chunk) => {
      const { data, error } = await supabase.from("project_analyses").select("*").in("project_id", chunk);
      if (error) throw new Error(error.message);
      return (data ?? []) as AnalysisRow[];
    });
  const oldById = new Map((await readAnalyses()).map((r) => [r.project_id, r]));

  // Mode ajout : il faut une analyse en place à compléter.
  const sansAnalyse = mode === "ajout" ? ids.filter((id) => !oldById.get(id) || oldById.get(id)!.error !== null) : [];
  if (sansAnalyse.length > 0) {
    log(`Mode ajout : ${sansAnalyse.length} projet(s) sans analyse valable à compléter (rien n'est fait) : ${sansAnalyse.join(", ")}`);
    return 1;
  }

  const readView = () =>
    inChunks(ids, async (chunk) => {
      const { data, error } = await supabase
        .from("project_matches")
        .select("project_id, company_id, score, matched_cfc")
        .in("project_id", chunk);
      if (error) throw new Error(error.message);
      return data ?? [];
    });
  const beforeView = await readView();
  const viewOf = (projectId: string, rows: typeof beforeView): MatchPreview[] =>
    rows
      .filter((m) => m.project_id === projectId && m.company_id && m.score !== null)
      .map((m) => ({ company_id: m.company_id!, score: m.score!, matched_cfc: [...(m.matched_cfc ?? [])].sort() }));

  const { data: companyRows, error: companyError } = await supabase
    .from("companies")
    .select("id, name, short_name, is_active, cfc_codes, cantons, project_sizes, wants_public_tenders, radius_km, base_east, base_north");
  if (companyError) throw new Error(companyError.message);
  const companies = (companyRows ?? []) as CompanyForMatch[];
  const unknownFiches = fiches.filter((f) => !companies.some((c) => f.company === c.short_name || f.company === c.name));
  if (unknownFiches.length > 0) {
    log(`Entreprise inconnue pour --fiche : ${unknownFiches.map((f) => f.company).join(", ")}`);
    return 1;
  }
  const triedCompanies = companies.map((c) => {
    const override = fiches.find((f) => f.company === c.short_name || f.company === c.name);
    return override ? { ...c, cfc_codes: override.codes } : c;
  });

  // Ce que chaque entreprise a déjà sur ces chantiers (pour signaler une perte qui coûterait un travail en cours).
  const engagements: Engagements = new Map();
  const note = (projectId: string, companyId: string, text: string) => {
    const k = engagementKey(projectId, companyId);
    engagements.set(k, [...(engagements.get(k) ?? []), text]);
  };
  for (const d of await inChunks(ids, async (chunk) => {
    const { data, error } = await supabase.from("offer_drafts").select("project_id, company_id, kind, status").in("project_id", chunk);
    if (error) throw new Error(error.message);
    return data ?? [];
  })) {
    note(d.project_id, d.company_id, `${d.kind === "offre" ? "une offre" : "une lettre"} (${d.status})`);
  }
  for (const c of await inChunks(ids, async (chunk) => {
    const { data, error } = await supabase.from("project_contacts").select("project_id, company_ids, status").in("project_id", chunk);
    if (error) throw new Error(error.message);
    return data ?? [];
  })) {
    for (const id of c.company_ids ?? []) note(c.project_id, id, `un message commun (${c.status})`);
  }
  for (const t of await inChunks(ids, async (chunk) => {
    // Une décision par entreprise (sa ligne), ou pour tout le chantier (ancien Tri : ses entreprises cochées).
    const { data, error } = await supabase.from("project_company_triage").select("project_id, company_id, cochees, decision").in("project_id", chunk);
    if (error) throw new Error(error.message);
    return data ?? [];
  })) {
    for (const id of t.company_id ? [t.company_id] : (t.cochees ?? [])) note(t.project_id, id, `une décision du Tri (${t.decision})`);
  }

  // Les fiches comptent pour une relecture complète, et pour un ajout qui touche aux faux-plafonds.
  const fichesEnJeu = mode === "complet" || ajouter!.some((c) => c === "283" || c.startsWith("283.") || CFC_PIERRE_NATURELLE.includes(c));
  const problemeFiches = ecrire && fichesEnJeu ? fichesPasAJour(companies) : null;
  if (problemeFiches && verifierFiches) {
    log(`Écriture refusée : saisissez d'abord les fiches (${problemeFiches}).`);
    log("Fiches attendues : Plâtrerie 271, 285, 227, 283.1, 283.2, 283.3, 283.5, 225.4 ; Charpente 214, 224, 283.4 ; Carrelage 281.6, 282.4, 281.4, 282.2.");
    log("Si ces fiches sont voulues ainsi : relancez avec --fiches-non-saisies (le récapitulatif le dira).");
    return 1;
  }

  // 1. Récapitulatif et confirmation, avant tout appel à l'IA.
  const modeLabel = mode === "ajout" ? `ajout de ${ajouter!.join(", ")} seulement` : "relecture complète";
  if (ecrire) {
    const recap = [
      "Récapitulatif avant écriture :",
      `  base visée : ${host}`,
      `  mode : ${modeLabel}`,
      `  chantiers : ${ids.length}`,
      `  dossier de sauvegarde : ${resolve(sauvegardeDir!)}`,
      `  modèle : ${MODEL}`,
      ...(problemeFiches ? [`  fiches non vérifiées : ${problemeFiches}`] : []),
      mode === "complet"
        ? "  à savoir : chaque analyse prend une date neuve ; le récapitulatif du matin et l'alerte annonceront ces chantiers comme nouveaux, et le bouton « Préparer les brouillons » d'« À valider » peut en préparer pour les entreprises qui les gagnent."
        : "  à savoir : la date d'analyse ne change pas (pas annoncés comme nouveaux), mais le bouton « Préparer les brouillons » d'« À valider » peut en préparer pour les entreprises qui gagnent un chantier.",
    ];
    for (const line of recap) log(line);
    if (!(await confirmer!(recap))) {
      log("Pas confirmé : rien n'est fait.");
      return 1;
    }
  }

  log(`${ids.length} projet(s), ${modeLabel}, avec ${MODEL}${ecrire ? "" : " — à blanc, rien n'est écrit"}`);
  if (fiches.length) log(`Fiches essayées en mémoire : ${fiches.map((f) => `${f.company} = ${f.codes.join(", ")}`).join(" ; ")}`);

  // 2. Toutes les réponses de l'IA d'abord. La première erreur arrête la relecture : rien n'est écrit.
  const results = new Map<string, { analysis: Analysis; model: string; input: number; output: number }>();
  let billedInput = 0;
  let outputTokens = 0;
  let stop: string | null = null;
  let next = 0;
  async function worker() {
    while (next < ids.length && !stop) {
      const id = ids[next++];
      const project = byId.get(id)!;
      try {
        const r = await analyze(project);
        const { input, cacheWrite, cacheRead, output } = r.usage;
        billedInput += input + cacheWrite * 1.25 + cacheRead * 0.1;
        outputTokens += output;
        if (!r.analysis) {
          stop ??= `${project.source}/${project.source_ref} : ${r.error}`;
          return;
        }
        results.set(id, { analysis: r.analysis, model: r.model, input: input + cacheWrite + cacheRead, output });
      } catch (e) {
        stop ??= `${project.source}/${project.source_ref} : ${e instanceof Error ? e.message : String(e)}`;
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const price = PRICES[MODEL];
  const cost = price ? (billedInput * price[0] + outputTokens * price[1]) / 1_000_000 : null;
  const costLine = cost === null ? "" : `, coût estimé ${cost.toFixed(4)} USD`;

  if (stop) {
    log(`Arrêt sur une erreur de l'IA (${results.size} réponse(s) obtenue(s) avant) : ${stop}`);
    log(`Rien n'a été écrit en base${costLine}.`);
    return 1;
  }

  // 3. Ce qui serait écrit, et avant → après.
  type Plan = {
    id: string;
    /** Mode complet : la nouvelle ligne. Mode ajout : null. */
    row: TablesInsert<"project_analyses"> | null;
    /** Mode ajout : les métiers complétés. Mode complet : null. */
    trades: Trade[] | null;
    /** Pertinence attendue après écriture, avec les fiches en base (comparée à la vue après écriture). */
    expected: MatchPreview[];
  };
  const plans: Plan[] = [];
  let divergences = 0;
  const gains = new Map<string, number>();
  const pertes = new Map<string, number>();
  for (const id of ids) {
    const p = byId.get(id)!;
    const old = oldById.get(id) ?? null;
    const r = results.get(id)!;
    const viewBefore = viewOf(id, beforeView);
    const oldForMatch: AnalysisForMatch | null = old
      ? { error: old.error, is_relevant_work: old.is_relevant_work, size: old.size, trades: tradesOf(old) }
      : null;
    if (!sameMatches(previewMatches(p, oldForMatch, companies), viewBefore)) divergences++;

    log("");
    log(`■ ${p.commune ?? "?"} — ${(p.title || p.nature || old?.summary || "").slice(0, 100)}  [${id}]`);
    log(`  avant : ${formatTrades(tradesOf(old))}`);
    log(`          → ${formatMatches(viewBefore, companies)}`);

    let shown: MatchPreview[];
    if (mode === "ajout") {
      const ajouts = tradesAAjouter(tradesOf(old), r.analysis.trades, ajouter!);
      if (ajouts.length === 0) {
        const deja = ajouter!.filter((c) => tradesOf(old).some((t) => t.cfc === c));
        const nonNotes = ajouter!.filter((c) => !deja.includes(c));
        log(
          `  pas touché : ${[...(deja.length ? [`${deja.join(", ")} déjà présent`] : []), ...(nonNotes.length ? [`${nonNotes.join(", ")} non noté par l'IA`] : [])].join(" ; ")}`,
        );
        log(`  l'IA a noté : ${formatTrades(r.analysis.trades)}`);
        log(`  son résumé : ${r.analysis.summary.replace(/\s+/g, " ").slice(0, 160)}`);
        continue;
      }
      const merged = [...tradesOf(old), ...ajouts];
      for (const t of ajouts) log(`  ajout : ${t.cfc} ${t.confidence} : ${t.reason}`);
      // Garantie du mode : avec les fiches en base, aucune entreprise ne perd le projet ni ne baisse de score.
      const expected = previewMatches(p, { ...oldForMatch!, trades: merged }, companies);
      const guard = diffMatches(previewMatches(p, oldForMatch, companies), expected);
      if (guard.perdus.length || guard.changes.some((c) => c.apres < c.avant)) {
        log(`Arrêt : l'ajout ferait perdre ce projet à une entreprise (${id}) ; rien n'est écrit.`);
        return 1;
      }
      shown = fiches.length ? previewMatches(p, { ...oldForMatch!, trades: merged }, triedCompanies) : expected;
      plans.push({ id, row: null, trades: merged, expected });
    } else {
      log(`  après : ${formatTrades(r.analysis.trades)}`);
      for (const t of r.analysis.trades) log(`          · ${t.cfc} ${t.confidence} : ${t.reason}`);
      const newForMatch = { error: null, is_relevant_work: r.analysis.is_relevant_work, size: r.analysis.size, trades: r.analysis.trades };
      shown = previewMatches(p, newForMatch, triedCompanies);
      log(`          → ${formatMatches(shown, triedCompanies)}`);
      plans.push({
        id,
        trades: null,
        expected: previewMatches(p, newForMatch, companies),
        row: {
          project_id: id,
          model: r.model,
          input_tokens: r.input,
          output_tokens: r.output,
          summary: r.analysis.summary,
          work_type: r.analysis.work_type,
          size: r.analysis.size,
          is_relevant_work: r.analysis.is_relevant_work,
          trades: r.analysis.trades,
          error: null,
          analyzed_at: new Date().toISOString(),
        },
      });
    }
    const diff = diffMatches(viewBefore, shown);
    for (const line of formatDiff(id, diff, triedCompanies, engagements)) log(`  ${line}`);
    for (const m of diff.gagnes) gains.set(m.company_id, (gains.get(m.company_id) ?? 0) + 1);
    for (const m of diff.perdus) pertes.set(m.company_id, (pertes.get(m.company_id) ?? 0) + 1);
  }

  log("");
  log(`Bilan : ${plans.length} projet(s) à écrire, ${ids.length - plans.length} pas touché(s)${fiches.length ? " (pertinence avec les fiches essayées)" : ""}.`);
  for (const c of triedCompanies) {
    const g = gains.get(c.id) ?? 0;
    const l = pertes.get(c.id) ?? 0;
    if (g || l) log(`  ${companyName(triedCompanies, c.id)} : gagne ${g}, perd ${l}`);
  }
  if (divergences > 0) {
    log(`Attention : pour ${divergences} projet(s), l'aperçu ne retrouve pas la vue project_matches sur l'analyse en place ;`);
    log("la règle de la vue a peut-être changé (src/analysis/apercu.ts doit la suivre).");
    if (ecrire) {
      log(`Rien n'est écrit tant que l'aperçu et la vue ne s'accordent pas${costLine}.`);
      return 1;
    }
  }

  if (!ecrire) {
    log("");
    log(`À blanc : rien n'a été écrit${costLine}.`);
    return 0;
  }
  if (plans.length === 0) {
    log(`Rien à écrire${costLine}.`);
    return 0;
  }

  // Ce qui va s'écrire doit être une analyse valable (trades en tableau de métiers connus…), sinon rien n'est écrit.
  for (const plan of plans) {
    const probleme = plan.row ? analysisRowProblem(plan.row, plan.id) : tradesProblem(plan.trades);
    if (probleme) {
      log(`Écriture refusée : la réponse pour ${plan.id} n'est pas une analyse valable (${probleme})${costLine}.`);
      return 1;
    }
  }

  // 4. Sauvegarde complète avant la première écriture. « wx » : un fichier existant n'est jamais écrasé.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = resolve(sauvegardeDir!, `relecture-${mode}-${stamp}.json`);
  const planById = new Map(plans.map((x) => [x.id, x]));
  const backup: Sauvegarde = {
    version: 3,
    mode,
    creeLe: new Date().toISOString(),
    base: host,
    modele: MODEL,
    projets: ids.map((id) => {
      const row = oldById.get(id);
      let ancienne: SavedRow | null = null;
      if (row) {
        const { cle_resume: _ignored, ...saved } = row;
        void _ignored;
        ancienne = saved;
      }
      const plan = planById.get(id);
      const prevue = !plan
        ? null
        : plan.row
          ? { analyzed_at: plan.row.analyzed_at!, trades: plan.row.trades as Json }
          : { analyzed_at: row!.analyzed_at, trades: plan.trades as Json };
      return { project_id: id, ancienne, prevue };
    }),
  };
  // La sauvegarde doit pouvoir être remise (même contrôle que --restaurer) : sinon on écrirait sans retour possible.
  const problemeSauvegarde = backupProblem(backup);
  if (problemeSauvegarde) {
    log(`Écriture refusée : la sauvegarde ne pourrait pas être remise (${problemeSauvegarde}). Rien n'est écrit${costLine}.`);
    return 1;
  }
  mkdirSync(dirname(backupPath), { recursive: true });
  writeFileSync(backupPath, JSON.stringify(backup, null, 2), { flag: "wx" });
  log("");
  log(`Sauvegarde complète écrite avant toute écriture : ${backupPath}`);

  // 5. Écriture conditionnelle, ligne par ligne.
  let written = 0;
  for (const plan of plans) {
    const old = oldById.get(plan.id) ?? null;
    const interrupted = (message: string) => {
      log("");
      log(`Écriture interrompue sur ${plan.id} : ${message}`);
      log(`${written} analyse(s) écrite(s). Pour les remettre : pnpm reanalyze --restaurer ${backupPath}`);
      return 1;
    };
    // La ligne doit être restée telle qu'à sa lecture (date et métiers).
    const { data: now, error: readError } = await supabase
      .from("project_analyses")
      .select("analyzed_at, trades")
      .eq("project_id", plan.id)
      .maybeSingle();
    if (readError) return interrupted(readError.message);
    const unchanged = old ? now !== null && sameInstant(now.analyzed_at, old.analyzed_at) && sameJson(now.trades, old.trades) : now === null;
    if (!unchanged) return interrupted("l'analyse a changé depuis sa lecture");

    const values = plan.trades ? { trades: plan.trades } : plan.row!;
    const result = old
      ? await supabase.from("project_analyses").update(values).eq("project_id", plan.id).eq("analyzed_at", old.analyzed_at).select("project_id")
      : await supabase.from("project_analyses").insert(plan.row!).select("project_id");
    if (result.error) return interrupted(result.error.message);
    if (!result.data || result.data.length !== 1) return interrupted("l'analyse a changé pendant l'écriture");
    written++;
  }

  // 6. La vue relue doit retrouver la prévision.
  const afterView = await readView();
  log("");
  log("Pertinence après écriture (vue project_matches) :");
  let ecarts = 0;
  for (const plan of plans) {
    const actual = viewOf(plan.id, afterView);
    const ok = sameMatches(actual, plan.expected);
    if (!ok) ecarts++;
    log(`  ${byId.get(plan.id)!.commune ?? "?"} [${plan.id}] → ${formatMatches(actual, companies)}${ok ? "" : `  ≠ prévu : ${formatMatches(plan.expected, companies)}`}`);
  }
  log(ecarts === 0 ? "La vue retrouve exactement la prévision pour chaque chantier écrit." : `Attention : ${ecarts} chantier(s) où la vue diffère de la prévision.`);
  log("");
  log(`✓ ${written} analyse(s) ${mode === "ajout" ? "complétée(s)" : "remplacée(s)"}${costLine}.`);
  log(`Pour revenir en arrière : pnpm reanalyze --restaurer ${backupPath}`);
  return ecarts === 0 ? 0 : 1;
}

/** Décision de remise pour une ligne : remettre (c'est encore ce que la relecture a écrit), déjà comme avant, ou laissée
 *  (elle a bougé depuis : une autre écriture est passée). Module pur. */
export function restoreDecision(
  current: { analyzed_at: string; trades: unknown } | null,
  entry: Sauvegarde["projets"][number],
): "remettre" | "deja" | "laisser" | "rien" {
  if (!entry.prevue) return "rien";
  const is = (x: { analyzed_at: string; trades: unknown } | null) =>
    current === null ? x === null : x !== null && sameInstant(current.analyzed_at, x.analyzed_at) && sameJson(current.trades, x.trades);
  if (is(entry.ancienne)) return "deja";
  if (is(entry.prevue)) return "remettre";
  return "laisser";
}

type Courante = { analyzed_at: string; trades: Json } | null;

/** Remet l'ancienne analyse des projets d'une sauvegarde, après récapitulatif et confirmation (comme une écriture).
 *  Seules les lignes encore telles que la relecture les a écrites sont remises. Avec forcer, les lignes qui ont bougé
 *  depuis le sont aussi, après une copie des lignes actuelles dans un nouveau fichier (une remise forcée se défait
 *  avec --restaurer sur ce fichier) ; une suppression n'est jamais forcée. Chaque écriture est conditionnelle (refus si
 *  la ligne a bougé pendant la remise). Code de sortie 0 seulement si tout ce qui devait être remis l'a été. */
export async function restaurer({
  path,
  forcer = false,
  confirmer,
  repoRoot,
  log = console.log,
  deps,
}: {
  path: string;
  forcer?: boolean;
  confirmer: (recap: string[]) => Promise<boolean>;
  /** La copie d'une remise forcée doit aller hors du dépôt, comme toute sauvegarde. */
  repoRoot: string;
  log?: (m: string) => void;
  deps?: Pick<Deps, "db">;
}) {
  let backup: Sauvegarde;
  try {
    backup = JSON.parse(readFileSync(path, "utf8")) as Sauvegarde;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    log(code === "ENOENT" ? `Fichier de sauvegarde introuvable : ${path}` : `Fichier de sauvegarde illisible : ${path}`);
    return 1;
  }
  // Tout le fichier est validé avant la moindre lecture ou écriture en base : une entrée fausse le refuse en entier.
  const probleme = backupProblem(backup);
  if (probleme) {
    log(`Fichier de sauvegarde refusé, rien n'est fait : ${probleme}.`);
    return 1;
  }
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host;
  if (backup.base !== host) {
    log(`Cette sauvegarde vient d'une autre base (${backup.base}) que celle-ci (${host}) : rien n'est fait.`);
    return 1;
  }
  const supabase = deps?.db ?? createAdminClient();

  // 1. État actuel de chaque ligne et décision.
  type Ligne = { entry: Sauvegarde["projets"][number]; current: NonNullable<Courante>; force: boolean };
  const aEcrire: Ligne[] = [];
  let deja = 0;
  let laissees = 0;
  let refusees = 0;
  for (const entry of backup.projets) {
    if (!entry.prevue) continue;
    const { data: current, error } = await supabase
      .from("project_analyses")
      .select("analyzed_at, trades")
      .eq("project_id", entry.project_id)
      .maybeSingle();
    if (error) {
      log(`Lecture impossible (${error.message}) : rien n'est fait.`);
      return 1;
    }
    const decision = restoreDecision(current, entry);
    if (decision === "deja") deja++;
    else if (decision === "remettre" && current) aEcrire.push({ entry, current, force: false });
    else if (decision === "laisser" && !forcer) {
      log(`Laissé tel quel (l'analyse a bougé depuis la relecture ; --forcer pour la remettre quand même) : ${entry.project_id}`);
      laissees++;
    } else if (decision === "laisser" && (!entry.ancienne || !current)) {
      log(`Refusé : une remise forcée ne supprime ni ne recrée une analyse : ${entry.project_id}`);
      refusees++;
    } else if (decision === "laisser" && current) aEcrire.push({ entry, current, force: true });
  }
  const forcees = aEcrire.filter((l) => l.force).length;
  const copieDir = dirname(resolve(path));
  if (forcees && !isOutside(copieDir, repoRoot)) {
    log(`La copie d'une remise forcée doit aller hors du dépôt (${copieDir}) : rien n'est fait.`);
    return 1;
  }

  const bilan = (remises: number, echecs: number) => {
    log(
      `Bilan : ${remises} remise(s), ${deja} déjà comme avant, ${laissees} laissée(s) telle(s) quelle(s), ` +
        `${refusees} refusée(s)${echecs ? `, ${echecs} en échec` : ""}.`,
    );
    return laissees + refusees + echecs === 0 && remises === aEcrire.length ? 0 : 1;
  };
  if (aEcrire.length === 0) return bilan(0, 0);

  // 2. Récapitulatif et confirmation.
  const recap = [
    "Récapitulatif avant remise :",
    `  base visée : ${host}`,
    `  sauvegarde : ${resolve(path)} (mode ${backup.mode}, du ${backup.creeLe})`,
    `  lignes à remettre : ${aEcrire.length}${forcees ? `, dont ${forcees} forcée(s) (elles ont bougé depuis la relecture)` : ""}`,
    ...aEcrire.filter((l) => l.force).map((l) => `    forcée : ${l.entry.project_id}`),
    `  déjà comme avant : ${deja} ; laissées : ${laissees} ; refusées : ${refusees}`,
  ];
  for (const line of recap) log(line);
  if (!(await confirmer(recap))) {
    log("Pas confirmé : rien n'est fait.");
    return 1;
  }

  // 3. Remise forcée : copie des lignes actuelles avant d'y toucher, dans une sauvegarde qui se remet elle-même.
  if (forcees) {
    const { data: rows, error } = await supabase
      .from("project_analyses")
      .select("*")
      .in("project_id", aEcrire.filter((l) => l.force).map((l) => l.entry.project_id));
    if (error) {
      log(`Lecture impossible avant la copie (${error.message}) : rien n'est fait.`);
      return 1;
    }
    const copie: Sauvegarde = {
      version: 3,
      mode: backup.mode,
      creeLe: new Date().toISOString(),
      base: host,
      modele: backup.modele,
      projets: aEcrire
        .filter((l) => l.force)
        .map((l) => {
          const row = (rows ?? []).find((r) => r.project_id === l.entry.project_id) as AnalysisRow | undefined;
          let actuelle: SavedRow | null = null;
          if (row) {
            const { cle_resume: _ignored, ...saved } = row;
            void _ignored;
            actuelle = saved;
          }
          const ancienne = l.entry.ancienne!;
          const prevue =
            backup.mode === "ajout"
              ? { analyzed_at: l.current.analyzed_at, trades: ancienne.trades }
              : { analyzed_at: ancienne.analyzed_at, trades: ancienne.trades };
          return { project_id: l.entry.project_id, ancienne: actuelle, prevue };
        }),
    };
    const copiePath = resolve(copieDir, `remise-forcee-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    writeFileSync(copiePath, JSON.stringify(copie, null, 2), { flag: "wx" });
    log(`Lignes actuelles copiées avant la remise forcée : ${copiePath}`);
  }

  // 4. Écritures conditionnelles.
  let remises = 0;
  let echecs = 0;
  for (const l of aEcrire) {
    const id = l.entry.project_id;
    const { data: now, error: readError } = await supabase.from("project_analyses").select("analyzed_at, trades").eq("project_id", id).maybeSingle();
    if (readError) {
      log(`Lecture impossible sur ${id} (${readError.message}) ; arrêt.`);
      echecs++;
      break;
    }
    const inchangee = now !== null && sameInstant(now.analyzed_at, l.current.analyzed_at) && sameJson(now.trades, l.current.trades);
    if (!inchangee) {
      log(`Refusé (la ligne a bougé pendant la remise) : ${id}`);
      refusees++;
      continue;
    }
    const ancienne = l.entry.ancienne;
    const result =
      backup.mode === "ajout"
          ? await supabase.from("project_analyses").update({ trades: ancienne!.trades }).eq("project_id", id).eq("analyzed_at", l.current.analyzed_at).select("project_id")
          : ancienne
            ? await supabase.from("project_analyses").update(ancienne).eq("project_id", id).eq("analyzed_at", l.current.analyzed_at).select("project_id")
            : await supabase.from("project_analyses").delete().eq("project_id", id).eq("analyzed_at", l.current.analyzed_at).select("project_id");
    if (result.error || !result.data || result.data.length !== 1) {
      log(`Échec sur ${id} : ${result.error?.message ?? "la ligne a bougé pendant l'écriture"} ; arrêt.`);
      echecs++;
      break;
    }
    remises++;
  }
  return bilan(remises, echecs);
}
