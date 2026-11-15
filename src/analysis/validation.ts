import { CFC_CODES, WORK_TYPES } from "./prompt";

// Validation de ce qui s'écrit dans project_analyses par la relecture ou la remise (module pur). La colonne trades n'a
// pas de contrainte en base : un trades qui n'est pas un tableau fait planter la vue project_matches pour tous les
// chantiers (« cannot extract elements from an object »). Une ligne n'est écrite que si elle passe ces contrôles ; un
// fichier de sauvegarde est refusé en entier à la première entrée fausse, avant toute écriture.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFIDENCES = ["haute", "moyenne", "faible"];
const SIZES = ["petit", "moyen", "grand"];
const TRADE_KEYS = ["cfc", "confidence", "reason"];
/** Colonnes d'une ligne project_analyses qu'une remise peut écrire (cle_resume est calculée par la base). */
export const ANALYSIS_COLUMNS = [
  "project_id",
  "summary",
  "work_type",
  "size",
  "is_relevant_work",
  "trades",
  "model",
  "input_tokens",
  "output_tokens",
  "error",
  "analyzed_at",
] as const;

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isInstant = (v: unknown) => typeof v === "string" && !Number.isNaN(Date.parse(v));
const nullOr = (v: unknown, ok: (x: unknown) => boolean) => v === null || ok(v);
const isCount = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** Métiers : un tableau de { cfc, confidence, reason }, codes de la liste, confiances connues, rien d'autre. */
export function tradesProblem(trades: unknown): string | null {
  if (!Array.isArray(trades)) return "trades n'est pas un tableau";
  for (const [i, t] of trades.entries()) {
    if (!isObject(t)) return `métier ${i + 1} : pas un objet`;
    const extra = Object.keys(t).filter((k) => !TRADE_KEYS.includes(k));
    if (extra.length) return `métier ${i + 1} : champ inconnu ${extra.join(", ")}`;
    if (typeof t.cfc !== "string" || !CFC_CODES.includes(t.cfc)) return `métier ${i + 1} : code inconnu ${String(t.cfc)}`;
    if (typeof t.confidence !== "string" || !CONFIDENCES.includes(t.confidence)) return `métier ${i + 1} : confiance inconnue ${String(t.confidence)}`;
    if (typeof t.reason !== "string") return `métier ${i + 1} : raison manquante`;
  }
  return null;
}

/** Ligne complète project_analyses (sans cle_resume) pour le projet attendu. */
export function analysisRowProblem(row: unknown, projectId: string): string | null {
  if (!isObject(row)) return "ligne d'analyse absente ou illisible";
  const extra = Object.keys(row).filter((k) => !(ANALYSIS_COLUMNS as readonly string[]).includes(k));
  if (extra.length) return `colonne inconnue ${extra.join(", ")}`;
  const missing = ANALYSIS_COLUMNS.filter((k) => !(k in row));
  if (missing.length) return `colonne manquante ${missing.join(", ")}`;
  if (row.project_id !== projectId) return `l'analyse est celle d'un autre chantier (${String(row.project_id)})`;
  if (typeof row.model !== "string" || row.model === "") return "modèle manquant";
  if (!isInstant(row.analyzed_at)) return "date d'analyse illisible";
  if (!nullOr(row.summary, (v) => typeof v === "string")) return "résumé illisible";
  if (!nullOr(row.work_type, (v) => (WORK_TYPES as readonly unknown[]).includes(v))) return `type de travaux inconnu ${String(row.work_type)}`;
  if (!nullOr(row.size, (v) => SIZES.includes(v as string))) return `taille inconnue ${String(row.size)}`;
  if (!nullOr(row.is_relevant_work, (v) => typeof v === "boolean")) return "is_relevant_work illisible";
  if (!nullOr(row.input_tokens, isCount) || !nullOr(row.output_tokens, isCount)) return "nombre de tokens illisible";
  if (!nullOr(row.error, (v) => typeof v === "string")) return "erreur illisible";
  return tradesProblem(row.trades);
}

/** Fichier de sauvegarde entier : le premier problème trouvé, ou null. */
export function backupProblem(backup: unknown): string | null {
  if (!isObject(backup)) return "fichier illisible";
  if (backup.version !== 3) return "version inconnue";
  if (backup.mode !== "complet" && backup.mode !== "ajout") return "mode inconnu";
  if (typeof backup.base !== "string" || !Array.isArray(backup.projets)) return "fichier incomplet";
  const seen = new Set<string>();
  for (const [i, e] of backup.projets.entries()) {
    const where = `entrée ${i + 1}`;
    if (!isObject(e) || typeof e.project_id !== "string" || !UUID.test(e.project_id)) return `${where} : identifiant de chantier invalide`;
    if (seen.has(e.project_id)) return `${where} : chantier en double ${e.project_id}`;
    seen.add(e.project_id);
    if (e.ancienne !== null) {
      const p = analysisRowProblem(e.ancienne, e.project_id);
      if (p) return `${where} (${e.project_id}), ancienne analyse : ${p}`;
    }
    if (e.prevue !== null) {
      if (!isObject(e.prevue) || !isInstant(e.prevue.analyzed_at)) return `${where} (${e.project_id}) : analyse prévue illisible`;
      const p = tradesProblem(e.prevue.trades);
      if (p) return `${where} (${e.project_id}), analyse prévue : ${p}`;
      if (backup.mode === "ajout" && e.ancienne === null) return `${where} (${e.project_id}) : mode ajout sans ancienne analyse`;
    }
  }
  return null;
}
