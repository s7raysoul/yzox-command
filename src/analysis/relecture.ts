import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { Json, Tables, TablesInsert } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { MODEL, PRICES, analyzeOne } from "./analyze";
import { previewMatches, type AnalysisForMatch, type CompanyForMatch, type MatchPreview } from "./apercu";
import type { Analysis } from "./prompt";

// Relecture ciblée : relance l'analyse de l'IA sur une liste précise de projets (identifiants). À blanc par défaut :
// rien n'est écrit, la commande montre avant → après. En écriture : l'ancienne analyse est d'abord sauvegardée dans un
// fichier hors du dépôt, toutes les réponses de l'IA sont obtenues avant la première écriture (une erreur arrête tout
// sans rien écrire), puis seule la ligne project_analyses de chaque projet demandé change. Aucun brouillon, aucun
// envoi : la commande ne lit que projects, companies, project_matches, et n'écrit que project_analyses.
//
// Deux modes :
//   - complet : la nouvelle analyse remplace l'ancienne (résumé, champs, tous les métiers) ;
//   - ajout (--ajouter 281.6,282.4) : de la réponse de l'IA, seuls les codes cités sont retenus, ajoutés aux métiers déjà
//     notés ; tout le reste de l'analyse reste tel quel. Un projet où l'IA ne note aucun de ces codes n'est pas touché.
//     Ajouter un métier ne peut faire perdre un chantier à aucune entreprise (vérifié avant d'écrire).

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
  version: 2;
  mode: Mode;
  creeLe: string;
  base: string;
  modele: string;
  /** ecriteLe et tradesEcrits : ce que la relecture a écrit (null si rien), pour ne remettre que ses propres lignes. */
  projets: {
    project_id: string;
    ancienne: SavedRow | null;
    ecriteLe: string | null;
    tradesEcrits: Json | null;
    reponse: Analysis | null;
  }[];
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

/** Mode ajout : les métiers de la réponse dont le code est cité et pas encore noté (le premier de chaque code). */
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

function formatDiff(d: MatchDiff, companies: readonly CompanyForMatch[]): string[] {
  const out: string[] = [];
  if (d.gagnes.length) out.push(`gagnent : ${formatMatches(d.gagnes, companies)}`);
  if (d.perdus.length) out.push(`PERDENT : ${formatMatches(d.perdus, companies)}`);
  for (const c of d.changes) out.push(`score : ${companyName(companies, c.company_id)} ${c.avant} → ${c.apres}`);
  return out.length ? out : ["aucune entreprise ne gagne ni ne perd ce projet"];
}

function sameMatches(a: readonly MatchPreview[], b: readonly MatchPreview[]) {
  const key = (l: readonly MatchPreview[]) => l.map((m) => `${m.company_id}:${m.score}:${m.matched_cfc.join("/")}`).sort().join("|");
  return key(a) === key(b);
}

async function inChunks<T>(ids: string[], load: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await load(ids.slice(i, i + CHUNK))));
  return out;
}

type Options = {
  ids: string[];
  ecrire: boolean;
  sauvegardeDir: string;
  repoRoot: string;
  /** Mode ajout : codes à retenir de la réponse de l'IA. Absent : relecture complète. */
  ajouter?: string[];
  fiches?: { company: string; codes: string[] }[];
  log?: (message: string) => void;
};

/** Relance l'analyse des projets demandés. Renvoie le code de sortie (0 : tout va bien). */
export async function relire({ ids, ecrire, sauvegardeDir, repoRoot, ajouter, fiches = [], log = console.log }: Options): Promise<number> {
  const mode: Mode = ajouter ? "ajout" : "complet";
  if (ids.length === 0) {
    log("Aucun identifiant de projet.");
    return 1;
  }
  if (ids.length > MAX_PROJECTS) {
    log(`${ids.length} projets demandés : au plus ${MAX_PROJECTS} par passage.`);
    return 1;
  }
  if (ajouter && ajouter.length === 0) {
    log("--ajouter attend au moins un code (ex. --ajouter 281.6,282.4).");
    return 1;
  }
  if (ecrire && fiches.length > 0) {
    log("--fiche ne sert qu'à l'aperçu à blanc : en écriture, la pertinence est relue dans la base.");
    return 1;
  }
  if (ecrire && !isOutside(sauvegardeDir, repoRoot)) {
    log(`Le dossier de sauvegarde doit être hors du dépôt : ${sauvegardeDir}`);
    return 1;
  }

  const supabase = createAdminClient();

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

  const oldRows = await inChunks(ids, async (chunk) => {
    const { data, error } = await supabase.from("project_analyses").select("*").in("project_id", chunk);
    if (error) throw new Error(error.message);
    return (data ?? []) as AnalysisRow[];
  });
  const oldById = new Map(oldRows.map((r) => [r.project_id, r]));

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

  // 1. Sauvegarde, avant tout appel et toute écriture. « wx » : un fichier existant n'est jamais écrasé.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = resolve(sauvegardeDir, `relecture-${mode}-${stamp}.json`);
  const backup: Sauvegarde = {
    version: 2,
    mode,
    creeLe: new Date().toISOString(),
    base: new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host,
    modele: MODEL,
    projets: ids.map((id) => {
      const row = oldById.get(id);
      let ancienne: SavedRow | null = null;
      if (row) {
        const { cle_resume: _ignored, ...saved } = row;
        void _ignored;
        ancienne = saved;
      }
      return { project_id: id, ancienne, ecriteLe: null, tradesEcrits: null, reponse: null };
    }),
  };
  const saveBackup = (flag: "wx" | "w") => writeFileSync(backupPath, JSON.stringify(backup, null, 2), { flag });
  if (ecrire) {
    mkdirSync(dirname(backupPath), { recursive: true });
    saveBackup("wx");
    log(`Ancienne analyse sauvegardée : ${backupPath}`);
  }

  const modeLabel = mode === "ajout" ? `ajout de ${ajouter!.join(", ")} seulement` : "relecture complète";
  log(`${ids.length} projet(s), ${modeLabel}, avec ${MODEL}${ecrire ? "" : " — à blanc, rien n'est écrit"}`);
  if (fiches.length) log(`Fiches essayées en mémoire : ${fiches.map((f) => `${f.company} = ${f.codes.join(", ")}`).join(" ; ")}`);

  // 2. Toutes les réponses de l'IA d'abord. La première erreur arrête la relecture : rien n'est écrit.
  const results = new Map<string, { analysis: Analysis; model: string; input: number; output: number }>();
  let billedInput = 0;
  let outputTokens = 0;
  let stop: string | null = null;
  let next = 0;
  const client = new Anthropic({ maxRetries: 4 });
  async function worker() {
    while (next < ids.length && !stop) {
      const id = ids[next++];
      const project = byId.get(id)!;
      try {
        const r = await analyzeOne(client, project);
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
  type Plan = { id: string; row: TablesInsert<"project_analyses"> | null; trades: Trade[] | null; diff: MatchDiff };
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

    let plan: Plan;
    if (mode === "ajout") {
      const ajouts = tradesAAjouter(tradesOf(old), r.analysis.trades, ajouter!);
      if (ajouts.length === 0) {
        log(`  rien à ajouter : l'IA ne note aucun de ${ajouter!.join(", ")} (ou il y est déjà) ; projet pas touché`);
        plans.push({ id, row: null, trades: null, diff: { gagnes: [], perdus: [], changes: [] } });
        continue;
      }
      const merged = [...tradesOf(old), ...ajouts];
      for (const t of ajouts) log(`  ajout : ${t.cfc} ${t.confidence} : ${t.reason}`);
      // Garantie du mode : avec les fiches en base, aucune entreprise ne perd le projet ni ne baisse de score.
      const after = previewMatches(p, { ...oldForMatch!, trades: merged }, companies);
      const guard = diffMatches(previewMatches(p, oldForMatch, companies), after);
      if (guard.perdus.length || guard.changes.some((c) => c.apres < c.avant)) {
        log(`Arrêt : l'ajout ferait perdre ce projet à une entreprise (${id}) ; rien n'est écrit.`);
        return 1;
      }
      const shown = fiches.length ? previewMatches(p, { ...oldForMatch!, trades: merged }, triedCompanies) : after;
      plan = { id, row: null, trades: merged, diff: diffMatches(viewBefore, shown) };
    } else {
      log(`  après : ${formatTrades(r.analysis.trades)}`);
      for (const t of r.analysis.trades) log(`          · ${t.cfc} ${t.confidence} : ${t.reason}`);
      const newForMatch = { error: null, is_relevant_work: r.analysis.is_relevant_work, size: r.analysis.size, trades: r.analysis.trades };
      const after = previewMatches(p, newForMatch, triedCompanies);
      log(`          → ${formatMatches(after, triedCompanies)}`);
      plan = {
        id,
        trades: null,
        diff: diffMatches(viewBefore, after),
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
      };
    }
    for (const line of formatDiff(plan.diff, triedCompanies)) log(`  ${line}`);
    for (const m of plan.diff.gagnes) gains.set(m.company_id, (gains.get(m.company_id) ?? 0) + 1);
    for (const m of plan.diff.perdus) pertes.set(m.company_id, (pertes.get(m.company_id) ?? 0) + 1);
    plans.push(plan);
  }

  const toWrite = plans.filter((x) => x.row || x.trades);
  log("");
  log(`Bilan : ${toWrite.length} projet(s) à écrire, ${plans.length - toWrite.length} pas touché(s)${fiches.length ? " (pertinence avec les fiches essayées)" : ""}.`);
  for (const c of triedCompanies) {
    const g = gains.get(c.id) ?? 0;
    const l = pertes.get(c.id) ?? 0;
    if (g || l) log(`  ${companyName(triedCompanies, c.id)} : gagne ${g}, perd ${l}`);
  }
  if (divergences > 0) {
    log(`Attention : pour ${divergences} projet(s), l'aperçu ne retrouve pas la vue project_matches sur l'analyse en place ;`);
    log("la règle de la vue a peut-être changé (src/analysis/apercu.ts doit la suivre).");
  }

  if (!ecrire) {
    log("");
    log(`À blanc : rien n'a été écrit${costLine}.`);
    return 0;
  }

  // 4. Écriture, ligne par ligne ; chaque ligne écrite est notée dans la sauvegarde pour pouvoir la remettre.
  let written = 0;
  for (const plan of toWrite) {
    const old = oldById.get(plan.id) ?? null;
    const entry = backup.projets.find((x) => x.project_id === plan.id)!;
    const interrupted = (message: string) => {
      log("");
      log(`Écriture interrompue sur ${plan.id} : ${message}`);
      log(`${written} analyse(s) écrite(s). Pour les remettre : pnpm reanalyze --restaurer ${backupPath}`);
      return 1;
    };
    let saved: { analyzed_at: string; trades: Json } | null;
    if (plan.trades) {
      // Mode ajout : seuls les métiers changent, et seulement si la ligne n'a pas bougé depuis la lecture.
      const { data, error } = await supabase
        .from("project_analyses")
        .update({ trades: plan.trades })
        .eq("project_id", plan.id)
        .eq("analyzed_at", old!.analyzed_at)
        .select("analyzed_at, trades")
        .maybeSingle();
      if (error) return interrupted(error.message);
      if (!data) return interrupted("l'analyse a changé depuis sa lecture");
      saved = data;
    } else {
      const { data, error } = await supabase.from("project_analyses").upsert(plan.row!).select("analyzed_at, trades").single();
      if (error) return interrupted(error.message);
      saved = data;
    }
    entry.ecriteLe = saved.analyzed_at;
    entry.tradesEcrits = saved.trades;
    entry.reponse = results.get(plan.id)!.analysis;
    saveBackup("w");
    written++;
  }

  const afterView = await readView();
  log("");
  log("Pertinence après écriture (vue project_matches) :");
  for (const plan of toWrite) {
    log(`  ${byId.get(plan.id)!.commune ?? "?"} [${plan.id}] → ${formatMatches(viewOf(plan.id, afterView), companies)}`);
  }
  log("");
  log(`✓ ${written} analyse(s) ${mode === "ajout" ? "complétée(s)" : "remplacée(s)"}${costLine}.`);
  log(`Pour revenir en arrière : pnpm reanalyze --restaurer ${backupPath}`);
  return 0;
}

/** Remet l'ancienne analyse des projets d'une sauvegarde. Une analyse qui a bougé depuis la relecture n'est pas écrasée,
 *  sauf avec forcer. Mode complet : un projet qui n'avait pas d'analyse avant la relecture la perd (il sera réanalysé
 *  normalement). Mode ajout : seuls les métiers sont remis. */
export async function restaurer({ path, forcer = false, log = console.log }: { path: string; forcer?: boolean; log?: (m: string) => void }) {
  const backup = JSON.parse(readFileSync(path, "utf8")) as Sauvegarde;
  if (backup.version !== 2 || !Array.isArray(backup.projets) || !["complet", "ajout"].includes(backup.mode)) {
    log("Fichier de sauvegarde inconnu.");
    return 1;
  }
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host;
  if (backup.base !== host) {
    log(`Cette sauvegarde vient d'une autre base (${backup.base}) que celle-ci (${host}) : rien n'est fait.`);
    return 1;
  }
  const supabase = createAdminClient();
  let restored = 0;
  let skipped = 0;
  for (const entry of backup.projets) {
    if (!entry.ecriteLe) continue; // jamais écrite par la relecture
    const { data: current, error } = await supabase
      .from("project_analyses")
      .select("analyzed_at, trades")
      .eq("project_id", entry.project_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const unchanged =
      current !== null &&
      current.analyzed_at === entry.ecriteLe &&
      JSON.stringify(current.trades) === JSON.stringify(entry.tradesEcrits);
    if (current && !unchanged && !forcer) {
      log(`Laissé tel quel (l'analyse a bougé depuis la relecture) : ${entry.project_id}`);
      skipped++;
      continue;
    }
    const result =
      backup.mode === "ajout" && entry.ancienne
        ? await supabase.from("project_analyses").update({ trades: entry.ancienne.trades }).eq("project_id", entry.project_id)
        : entry.ancienne
          ? await supabase.from("project_analyses").upsert(entry.ancienne)
          : await supabase.from("project_analyses").delete().eq("project_id", entry.project_id);
    if (result.error) {
      log(`Arrêt sur ${entry.project_id} : ${result.error.message} (${restored} remise(s) avant)`);
      return 1;
    }
    restored++;
  }
  log(`✓ ${restored} analyse(s) remise(s) comme avant la relecture${skipped ? `, ${skipped} laissée(s) telle(s) quelle(s)` : ""}.`);
  return 0;
}
