import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { Tables, TablesInsert } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { MODEL, PRICES, analyzeOne } from "./analyze";
import { previewMatches, type AnalysisForMatch, type CompanyForMatch, type MatchPreview } from "./apercu";
import type { Analysis } from "./prompt";

// Relecture ciblée : relance l'analyse de l'IA sur une liste précise de projets (identifiants). À blanc par défaut :
// rien n'est écrit, la commande montre avant → après. En écriture : l'ancienne analyse est d'abord sauvegardée dans un
// fichier hors du dépôt, toutes les réponses de l'IA sont obtenues avant la première écriture (une erreur arrête tout
// sans rien écrire), puis seule la ligne project_analyses de chaque projet demandé est remplacée. Aucun brouillon,
// aucun envoi : la commande ne lit ni n'écrit rien d'autre que projects (lecture), companies (lecture),
// project_matches (lecture) et project_analyses (les lignes demandées).

type Project = Tables<"projects">;
type AnalysisRow = Tables<"project_analyses">;
type SavedRow = Omit<AnalysisRow, "cle_resume">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONCURRENCY = 3;
const CHUNK = 100;
export const MAX_PROJECTS = 500;

export type Sauvegarde = {
  version: 1;
  creeLe: string;
  base: string;
  modele: string;
  projets: { project_id: string; ancienne: SavedRow | null; ecriteLe: string | null; nouvelle: Analysis | null }[];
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

function tradesOf(row: { trades: unknown } | null): AnalysisForMatch["trades"] {
  return Array.isArray(row?.trades) ? (row.trades as AnalysisForMatch["trades"]) : [];
}

export function formatTrades(trades: AnalysisForMatch["trades"]): string {
  if (trades.length === 0) return "(aucun métier)";
  return trades.map((t) => `${t.cfc} ${t.confidence}`).join(", ");
}

function formatMatches(matches: MatchPreview[], companies: CompanyForMatch[]): string {
  if (matches.length === 0) return "aucune entreprise";
  const name = (id: string) => {
    const c = companies.find((x) => x.id === id);
    return c?.short_name || c?.name || id;
  };
  return [...matches]
    .sort((a, b) => b.score - a.score || name(a.company_id).localeCompare(name(b.company_id)))
    .map((m) => `${name(m.company_id)} (score ${m.score}, ${m.matched_cfc.join("/")})`)
    .join(", ");
}

function sameMatches(a: MatchPreview[], b: MatchPreview[]) {
  const key = (l: MatchPreview[]) =>
    l.map((m) => `${m.company_id}:${m.score}:${m.matched_cfc.join("/")}`).sort().join("|");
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
  fiches?: { company: string; codes: string[] }[];
  log?: (message: string) => void;
};

/** Relance l'analyse des projets demandés. Renvoie le code de sortie (0 : tout va bien). */
export async function relire({ ids, ecrire, sauvegardeDir, repoRoot, fiches = [], log = console.log }: Options): Promise<number> {
  if (ids.length === 0) {
    log("Aucun identifiant de projet.");
    return 1;
  }
  if (ids.length > MAX_PROJECTS) {
    log(`${ids.length} projets demandés : au plus ${MAX_PROJECTS} par passage.`);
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

  const beforeView = await inChunks(ids, async (chunk) => {
    const { data, error } = await supabase
      .from("project_matches")
      .select("project_id, company_id, score, matched_cfc")
      .in("project_id", chunk);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  const viewOf = (projectId: string, rows: typeof beforeView): MatchPreview[] =>
    rows
      .filter((m) => m.project_id === projectId && m.company_id && m.score !== null)
      .map((m) => ({ company_id: m.company_id!, score: m.score!, matched_cfc: [...(m.matched_cfc ?? [])].sort() }));

  const { data: companyRows, error: companyError } = await supabase
    .from("companies")
    .select("id, name, short_name, is_active, cfc_codes, cantons, project_sizes, wants_public_tenders, radius_km, base_east, base_north");
  if (companyError) throw new Error(companyError.message);
  const companies = (companyRows ?? []) as CompanyForMatch[];
  const triedCompanies = companies.map((c) => {
    const override = fiches.find((f) => f.company === c.short_name || f.company === c.name);
    return override ? { ...c, cfc_codes: override.codes } : c;
  });
  const unknownFiches = fiches.filter((f) => !companies.some((c) => f.company === c.short_name || f.company === c.name));
  if (unknownFiches.length > 0) {
    log(`Entreprise inconnue pour --fiche : ${unknownFiches.map((f) => f.company).join(", ")}`);
    return 1;
  }

  // 1. Sauvegarde, avant tout appel et toute écriture. « wx » : un fichier existant n'est jamais écrasé.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = resolve(sauvegardeDir, `relecture-${stamp}.json`);
  const backup: Sauvegarde = {
    version: 1,
    creeLe: new Date().toISOString(),
    base: new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host,
    modele: MODEL,
    projets: ids.map((id) => {
      const row = oldById.get(id);
      if (!row) return { project_id: id, ancienne: null, ecriteLe: null, nouvelle: null };
      const { cle_resume: _ignored, ...saved } = row;
      void _ignored;
      return { project_id: id, ancienne: saved, ecriteLe: null, nouvelle: null };
    }),
  };
  const saveBackup = (flag: "wx" | "w") => writeFileSync(backupPath, JSON.stringify(backup, null, 2), { flag });
  if (ecrire) {
    mkdirSync(dirname(backupPath), { recursive: true });
    saveBackup("wx");
    log(`Ancienne analyse sauvegardée : ${backupPath}`);
  }

  log(`${ids.length} projet(s) à relire avec ${MODEL}${ecrire ? "" : " — à blanc, rien n'est écrit"}`);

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

  // 3. Avant → après.
  let divergences = 0;
  for (const id of ids) {
    const p = byId.get(id)!;
    const old = oldById.get(id) ?? null;
    const r = results.get(id)!;
    const viewBefore = viewOf(id, beforeView);
    const oldForMatch = old
      ? { error: old.error, is_relevant_work: old.is_relevant_work, size: old.size, trades: tradesOf(old) }
      : null;
    if (!sameMatches(previewMatches(p, oldForMatch, companies), viewBefore)) divergences++;
    const newForMatch = { error: null, is_relevant_work: r.analysis.is_relevant_work, size: r.analysis.size, trades: r.analysis.trades };
    log("");
    log(`■ ${p.commune ?? "?"} — ${(p.title || p.nature || old?.summary || "").slice(0, 100)}  [${id}]`);
    log(`  avant : ${formatTrades(tradesOf(old))}`);
    log(`          → ${formatMatches(viewBefore, companies)}`);
    log(`  après : ${formatTrades(r.analysis.trades)}`);
    for (const t of r.analysis.trades) log(`          · ${t.cfc} ${t.confidence} : ${t.reason}`);
    if (!ecrire) {
      log(`          → ${formatMatches(previewMatches(p, newForMatch, triedCompanies), triedCompanies)}${fiches.length ? " (fiches essayées)" : ""}`);
    }
  }
  if (divergences > 0) {
    log("");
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
  for (const id of ids) {
    const r = results.get(id)!;
    const row: TablesInsert<"project_analyses"> = {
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
    };
    const { data, error } = await supabase.from("project_analyses").upsert(row).select("analyzed_at").single();
    if (error) {
      log("");
      log(`Écriture interrompue sur ${id} : ${error.message}`);
      log(`${written} analyse(s) écrite(s). Pour les remettre : pnpm reanalyze --restaurer ${backupPath}`);
      return 1;
    }
    const entry = backup.projets.find((x) => x.project_id === id)!;
    entry.ecriteLe = data.analyzed_at;
    entry.nouvelle = r.analysis;
    saveBackup("w");
    written++;
  }

  const afterView = await inChunks(ids, async (chunk) => {
    const { data, error } = await supabase
      .from("project_matches")
      .select("project_id, company_id, score, matched_cfc")
      .in("project_id", chunk);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
  log("");
  log("Pertinence après écriture (vue project_matches) :");
  for (const id of ids) {
    log(`  ${byId.get(id)!.commune ?? "?"} [${id}] → ${formatMatches(viewOf(id, afterView), companies)}`);
  }
  log("");
  log(`✓ ${written} analyse(s) remplacée(s)${costLine}.`);
  log(`Pour revenir en arrière : pnpm reanalyze --restaurer ${backupPath}`);
  return 0;
}

/** Remet l'ancienne analyse des projets d'une sauvegarde. Une analyse refaite depuis la relecture n'est pas écrasée,
 *  sauf avec forcer. Un projet qui n'avait pas d'analyse avant la relecture la perd (il sera réanalysé normalement). */
export async function restaurer({ path, forcer = false, log = console.log }: { path: string; forcer?: boolean; log?: (m: string) => void }) {
  const backup = JSON.parse(readFileSync(path, "utf8")) as Sauvegarde;
  if (backup.version !== 1 || !Array.isArray(backup.projets)) {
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
      .select("analyzed_at")
      .eq("project_id", entry.project_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (current && current.analyzed_at !== entry.ecriteLe && !forcer) {
      log(`Laissé tel quel (analysé de nouveau depuis la relecture) : ${entry.project_id}`);
      skipped++;
      continue;
    }
    const result = entry.ancienne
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
