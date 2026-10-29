"use server";

import { revalidatePath } from "next/cache";
import { PRICE_BUCKET } from "@/estimates/library";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";
import { startJob, type JobType } from "@/jobs/run";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";

export type JobStart = { jobId?: string; error?: string };
export type JobStatus = { status: "queued" | "running" | "done" | "error"; message?: string; error?: string };

// Tâches qui appellent l'IA : refusées sans clé API. La collecte et le récapitulatif s'en passent.
const NEEDS_AI: JobType[] = ["dossier", "draft", "drafts", "followups", "architects", "estimate"];

async function start(type: JobType, payload: Parameters<typeof startJob>[1]): Promise<JobStart> {
  const { user } = await requireUser();
  if (NEEDS_AI.includes(type) && !process.env.ANTHROPIC_API_KEY) return { error: "Clé API Anthropic manquante." };
  try {
    return { jobId: await startJob(type, payload, user.id) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// Une tâche par source, en parallèle : même la première collecte (30 jours) reste sous les 15 minutes par tâche.
export async function startCollect() {
  return start("daily", {});
}

export async function startDraftsBatch() {
  return start("drafts", {});
}

export async function startDraft(projectId: string, companyId: string) {
  return start("draft", { projectId, companyId });
}

export async function startFollowUps() {
  return start("followups", {});
}

export async function startArchitects() {
  return start("architects", {});
}

export async function startArchitectSearch(architectId: string) {
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  return start("architects", { architectId });
}

// Envoi immédiat d'un récapitulatif sur les dernières 24 heures, avec les réglages enregistrés (administrateurs).
export async function startDigestTest() {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  return start("digest", { test: true });
}

export async function startDossier(projectId: string, paths: string[]) {
  // Les chemins doivent appartenir au dossier de ce projet dans le stockage.
  if (paths.length === 0 || paths.some((p) => !p.startsWith(`${projectId}/`))) return { error: "Fichiers invalides." };
  return start("dossier", { projectId, paths });
}

// Série de prix déjà déposée dans le stockage par le navigateur : <projet>/chiffrage/<uuid>/<nom du fichier>.
export async function startEstimate(projectId: string, companyId: string, path: string) {
  await requireUser();
  const [folder, kind, unique, name, ...rest] = String(path ?? "").split("/");
  const validPath =
    UUID_RE.test(projectId) &&
    folder === projectId &&
    kind === "chiffrage" &&
    UUID_RE.test(unique ?? "") &&
    /^[\w.-]+$/.test(name ?? "") &&
    name !== "." &&
    name !== ".." &&
    rest.length === 0;
  if (!validPath) return { error: "Fichier invalide : déposez-le à nouveau." };
  const result = UUID_RE.test(companyId) ? await start("estimate", { projectId, companyId, path }) : { error: "Entreprise introuvable." };
  // Tâche refusée : le fichier déposé ne sera jamais lu, on le retire tout de suite.
  if (result.error) await createAdminClient().storage.from(PRICE_BUCKET).remove([path]);
  return result;
}

/** Message lisible pour le résultat d'une tâche terminée. */
function describe(type: string, result: Record<string, unknown> | null) {
  if (!result) return undefined;
  if (type === "collect") {
    const summaries = (result.summaries ?? []) as { created: number; status: string; source: string }[];
    const created = summaries.reduce((sum, s) => sum + (s.created ?? 0), 0);
    const failed = summaries.filter((s) => s.status === "error").map((s) => s.source);
    const analyzed = (result.analysis as { analyzed?: number } | null)?.analyzed ?? 0;
    return [
      created > 0 ? `${created} nouveaux projets.` : "Aucun nouveau projet.",
      analyzed > 0 ? `${analyzed} analysés par l'IA.` : "",
      failed.length > 0 ? `Échec : ${failed.join(", ")}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (type === "daily") {
    const started = ((result.started ?? []) as string[]).length;
    return `Collecte lancée pour ${started} sources en parallèle : les résultats apparaissent dans quelques minutes.`;
  }
  if (type === "drafts" && Array.isArray(result.started)) {
    return `Préparation lancée pour ${result.started.length} entreprises : les brouillons arrivent dans quelques minutes.`;
  }
  if (type === "drafts") {
    const { created = 0, remaining = 0 } = result as { created?: number; remaining?: number };
    if (created === 0) return "Aucun nouveau projet très pertinent à préparer.";
    return `${created} brouillon${created > 1 ? "s" : ""} préparé${created > 1 ? "s" : ""}.${remaining > 0 ? ` ${remaining} autres au prochain clic.` : ""}`;
  }
  if (type === "followups") {
    const { created = 0, createdGranted = 0, remaining = 0, errors = [], skipped } = result as {
      created?: number;
      createdGranted?: number;
      remaining?: number;
      errors?: string[];
      skipped?: string;
    };
    if (skipped) return skipped;
    if (created === 0) return errors.length > 0 ? `Aucune relance préparée : ${errors[0]}` : "Aucune relance à préparer.";
    const s = created > 1 ? "s" : "";
    return [
      `${created} relance${s} préparée${s}${createdGranted > 0 ? ` (dont ${createdGranted} permis délivré${createdGranted > 1 ? "s" : ""})` : ""}.`,
      remaining > 0 ? `${remaining} autres au prochain clic.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (type === "architects" && typeof result.found === "boolean") {
    // Recherche d'un seul bureau (bouton « Chercher l'e-mail »).
    const { found, email, filled = 0, note, skipped } = result as {
      found: boolean;
      email?: string | null;
      filled?: number;
      note?: string;
      skipped?: string;
    };
    if (skipped) return skipped;
    if (!found) return `Aucun e-mail officiel trouvé.${note ? ` ${note}` : ""}`;
    return `E-mail trouvé : ${email}.${filled > 0 ? ` ${filled} brouillon${filled > 1 ? "s" : ""} complété${filled > 1 ? "s" : ""}.` : ""}`;
  }
  if (type === "architects") {
    const { searched = 0, found = 0, filled = 0, remaining = 0, linked = 0, errors = [], skipped } = result as {
      searched?: number;
      found?: number;
      filled?: number;
      remaining?: number;
      linked?: number;
      errors?: string[];
      skipped?: string;
    };
    if (skipped) return skipped;
    if (searched === 0) {
      if (errors.length > 0) return `Aucune recherche aboutie : ${errors[0]}`;
      return linked > 0 ? `${linked} projets reliés à leur architecte ; aucun e-mail à chercher.` : "Aucun e-mail à chercher.";
    }
    return [
      `${found} e-mail${found > 1 ? "s" : ""} trouvé${found > 1 ? "s" : ""} sur ${searched} cabinet${searched > 1 ? "s" : ""} ; ${filled} brouillon${filled > 1 ? "s" : ""} complété${filled > 1 ? "s" : ""}.`,
      remaining > 0 ? `${remaining} autres au prochain clic.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (type === "digest") {
    const { sent = 0, test, skipped } = result as { sent?: number; test?: boolean; skipped?: string };
    if (skipped === "désactivé") return "Récapitulatif désactivé.";
    if (skipped) return "Rien à signaler : aucun e-mail envoyé.";
    return `Récapitulatif${test ? " de test" : ""} envoyé à ${sent} destinataire${sent > 1 ? "s" : ""}.`;
  }
  if (type === "estimate") {
    const { positions = 0, matched = 0, truncated, failedChunks = 0, skipped } = result as {
      positions?: number;
      matched?: number;
      truncated?: boolean;
      failedChunks?: number;
      skipped?: string;
    };
    if (skipped) return skipped;
    return [
      `Chiffrage prêt : ${matched} position${matched > 1 ? "s" : ""} sur ${positions} retrouvée${matched > 1 ? "s" : ""} dans la bibliothèque${truncated ? " (fichier tronqué)" : ""}.`,
      failedChunks > 0 ? "Une partie des positions n'a pas pu être traitée : relancez plus tard." : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  return "Terminé.";
}

export async function getJobStatus(jobId: string): Promise<JobStatus> {
  const { supabase } = await requireUser();
  const { data: job } = await supabase.from("jobs").select("type, status, result, error").eq("id", jobId).maybeSingle();
  if (!job) return { status: "error", error: "Tâche introuvable." };
  if (job.status === "done") {
    revalidatePath("/", "layout");
    return { status: "done", message: describe(job.type, job.result as Record<string, unknown> | null) };
  }
  if (job.status === "error") return { status: "error", error: job.error ?? "Échec de la tâche." };
  return { status: job.status as JobStatus["status"] };
}

