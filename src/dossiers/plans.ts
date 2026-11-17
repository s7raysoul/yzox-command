import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICE_BUCKET } from "@/estimates/library";
import { supprimerDuStockage } from "@/lib/stockage";
import type { Database } from "@/lib/database.types";
import { storageName } from "@/lib/storage-name";
import { UUID_RE } from "@/lib/validation";
import { MAX_PLAN_BYTES, MAX_PLANS } from "@/quotes/limits";
import type { DossierPlanFile, FileReport } from "./files";

// Plans (PDF et images) du dossier d'appel d'offres déposé sur la fiche d'un projet, gardés pour les devis sur plans dans le
// dépôt « dossiers » sous dossier-plans/<projet>/<uuid>/ : seul le serveur les lit, les copie et les supprime.

type Client = SupabaseClient<Database>;

const ROOT = "dossier-plans";
export const MAX_KEPT_PLANS = 30;
export const MAX_KEPT_BYTES = 150 * 1024 * 1024;
export const PLAN_RETENTION_DAYS = 120;
// Fichiers enregistrés sans ligne (dépôt interrompu entre les deux) : supprimés après ce délai, comme les plans de devis.
const ORPHAN_MS = 2 * 60 * 60_000;

const MEDIA_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
// Mots qui désignent un plan dans le nom d'un PDF : cochés d'avance, contrairement au cahier des charges ou à la série de prix.
const PLAN_WORDS = /^(plans?|coupes?|facades?|elevations?|situations?|implantations?)$/;

function extension(name: string) {
  return name.toLowerCase().split(".").pop() ?? "";
}

/** Le nom du fichier (dossiers du ZIP compris) évoque-t-il un plan ? Seuls les PDF sont concernés. */
export function looksLikePlan(name: string) {
  if (extension(name) !== "pdf") return false;
  const words = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[^a-z]+/);
  return words.some((w) => PLAN_WORDS.test(w));
}

/** Nom lisible d'un fichier du dossier : chemin dans le ZIP le plus profond, sans le nom des archives. */
function displayName(name: string) {
  const inner = name.split(" › ").pop() ?? name;
  return inner.length > 500 ? `…${inner.slice(-499)}` : inner;
}

function skip(report: FileReport, reason: string) {
  report.note = report.note ? `${report.note} ; ${reason}` : reason;
}

/**
 * Garde les PDF et images d'un dossier déposé, dans l'ordre du dossier : les premiers jusqu'à 30 fichiers et 150 Mo, chacun
 * de 50 Mo au plus (limite d'un plan de devis). Les fichiers écartés sont signalés dans le compte rendu du dossier.
 * Remplace les fichiers gardés lors des dépôts précédents, seulement une fois les nouveaux enregistrés, ou si le dossier n'en
 * contient aucun ; un dépôt lu en parallèle et enregistré après celui-ci n'est jamais effacé.
 */
export async function keepDossierPlans(admin: Client, projectId: string, files: DossierPlanFile[]) {
  const storage = admin.storage.from(PRICE_BUCKET);
  const unique = crypto.randomUUID();
  const rows: Database["public"]["Tables"]["project_plan_files"]["Insert"][] = [];
  const kept: DossierPlanFile[] = [];
  let bytes = 0;
  let full = false;
  let failed = false;
  // Plans déjà gardés avant ce dépôt : un dossier sans plan ne remplace qu'eux.
  const { data: before } = await admin.from("project_plan_files").select("id").eq("project_id", projectId);

  for (const file of files) {
    const size = file.data.length;
    if (size > MAX_PLAN_BYTES) {
      skip(file.report, "non gardé pour les devis : plus de 50 Mo");
      continue;
    }
    full ||= rows.length >= MAX_KEPT_PLANS || bytes + size > MAX_KEPT_BYTES;
    if (full) {
      skip(file.report, `non gardé pour les devis : au-delà de ${MAX_KEPT_PLANS} fichiers ou 150 Mo`);
      continue;
    }
    const ext = extension(file.name);
    const base = storageName(displayName(file.name).split("/").pop()!.slice(0, -(ext.length + 1))).slice(0, 100) || "plan";
    // Numéro en tête : deux fichiers de même nom dans des dossiers différents du ZIP restent distincts.
    const path = `${ROOT}/${projectId}/${unique}/${String(rows.length + 1).padStart(2, "0")}-${base}.${ext}`;
    const { error } = await storage.upload(path, file.data, { contentType: MEDIA_TYPES[ext] });
    if (error) {
      failed = true;
      skip(file.report, "non gardé pour les devis : enregistrement impossible");
      continue;
    }
    rows.push({ project_id: projectId, path, name: displayName(file.name), size, media_type: MEDIA_TYPES[ext] });
    kept.push(file);
    bytes += size;
  }

  let insertedAt: string | null = null;
  if (rows.length > 0) {
    const { data: inserted, error } = await admin.from("project_plan_files").insert(rows).select("created_at");
    if (error || !inserted?.length) {
      await supprimerDuStockage(storage, rows.map((r) => r.path), "plans du dossier : copie annulée");
      for (const file of kept) skip(file.report, "non gardé pour les devis : enregistrement impossible");
      return { kept: 0 };
    }
    insertedAt = inserted[0].created_at;
  }
  // Images : « Format non lu » devient « gardé », pour qu'on ne les croie pas perdues.
  for (const file of kept) if (file.report.note?.startsWith("Format non lu")) file.report.note = "Gardé pour les devis sur plans, non lu";
  // Aucun plan enregistré à cause d'une panne du stockage : les plans précédents restent.
  if (!insertedAt && (failed || !before?.length)) return { kept: 0 };
  // Seuls les plans enregistrés avant ceux-ci sont remplacés : le dépôt le plus récent l'emporte, même lu en parallèle.
  const replaced = admin.from("project_plan_files").delete().eq("project_id", projectId);
  const { data: previous } = await (insertedAt
    ? replaced.lt("created_at", insertedAt).not("path", "like", `${ROOT}/${projectId}/${unique}/%`)
    : replaced.in("id", (before ?? []).map((p) => p.id))
  ).select("path");
  if (previous?.length) await supprimerDuStockage(storage, previous.map((p) => p.path), "plans du dossier : anciens remplacés");
  return { kept: rows.length };
}

/**
 * Copie les plans du dossier choisis (vérifiés : lisibles par l'utilisateur et rattachés au projet) dans le dossier des plans
 * d'un devis, déjà vérifié par l'appelant. Le préfixe « dossier- » les distingue des plans déposés (« 01-… »).
 */
export async function copyDossierPlans(
  supabase: Client,
  admin: Client,
  projectId: string,
  ids: string[],
  folder: string,
): Promise<{ error?: string }> {
  if (ids.length === 0) return {};
  if (ids.length > MAX_PLANS || ids.some((id) => !UUID_RE.test(id)) || new Set(ids).size !== ids.length) {
    return { error: "Plans du dossier invalides : rechargez la page." };
  }
  const { data: rows } = await supabase.from("project_plan_files").select("path").eq("project_id", projectId).in("id", ids);
  const prefix = `${ROOT}/${projectId}/`;
  const names = (rows ?? []).map((r) => r.path.split("/").pop() ?? "");
  if (
    rows?.length !== ids.length ||
    rows.some((r) => !r.path.startsWith(prefix) || r.path.split("/").length !== 4) ||
    names.some((n) => !/^[\w.-]+\.(pdf|jpe?g|png|webp)$/i.test(n))
  ) {
    return { error: "Plans du dossier introuvables (supprimés après 120 jours ou remplacés) : rechargez la page." };
  }
  const storage = admin.storage.from(PRICE_BUCKET);
  const copied = await Promise.all(rows.map((r, i) => storage.copy(r.path, `${folder}/dossier-${names[i]}`)));
  return copied.some((c) => c.error) ? { error: "Copie des plans du dossier impossible : réessayez." } : {};
}

/**
 * Nettoyage du matin : plans gardés depuis plus de 120 jours supprimés, puis tout dossier de fichiers sans ligne (projet
 * supprimé, dépôt remplacé dont la suppression a échoué, dépôt interrompu) retiré du stockage.
 */
export async function cleanupDossierPlans(admin: Client) {
  const now = Date.now();
  const storage = admin.storage.from(PRICE_BUCKET);
  const { data: expired } = await admin
    .from("project_plan_files")
    .delete()
    .lt("created_at", new Date(now - PLAN_RETENTION_DAYS * 86_400_000).toISOString())
    .select("path");
  if (expired?.length) await supprimerDuStockage(storage, expired.map((e) => e.path), "plans du dossier : trop anciens");

  let removed = 0;
  const { data: projects } = await storage.list(ROOT, { limit: 1000 });
  for (const project of (projects ?? []).filter((o) => !o.id)) {
    const { data: rows } = UUID_RE.test(project.name)
      ? await admin.from("project_plan_files").select("path").eq("project_id", project.name)
      : { data: [] };
    const used = new Set((rows ?? []).map((r) => r.path.split("/").slice(0, 3).join("/")));
    const { data: folders } = await storage.list(`${ROOT}/${project.name}`, { limit: 1000 });
    for (const unique of (folders ?? []).filter((o) => !o.id)) {
      const folder = `${ROOT}/${project.name}/${unique.name}`;
      if (used.has(folder)) continue;
      const { data: files } = await storage.list(folder, { limit: 1000 });
      const newest = Math.max(0, ...(files ?? []).map((f) => Date.parse(f.created_at ?? "") || 0));
      if (now - newest < ORPHAN_MS) continue;
      const paths = (files ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`);
      if (paths.length > 0) await supprimerDuStockage(storage, paths, "plans du dossier : retirés");
      removed++;
    }
  }
  return { expired: expired?.length ?? 0, removedFolders: removed };
}
