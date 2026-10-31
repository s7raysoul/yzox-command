"use server";

import { revalidatePath } from "next/cache";
import { PRICE_BUCKET } from "@/estimates/library";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";
import { startJob, type JobType } from "@/jobs/run";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPlanFolder, listPlans, removePlanFolder } from "@/quotes/storage";
import { UUID_RE, isEmail } from "@/lib/validation";

export type JobStart = { jobId?: string; error?: string };
export type JobStatus = { status: "queued" | "running" | "done" | "error"; message?: string; error?: string };

// Tâches qui appellent l'IA : refusées sans clé API. La collecte et le récapitulatif s'en passent.
const NEEDS_AI: JobType[] = ["dossier", "draft", "drafts", "followups", "architects", "estimate", "quote"];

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

export type QuoteInput = {
  title: string;
  clientName: string;
  clientAddress: string;
  clientEmail?: string;
  description: string;
  folder: string;
};

function checkQuoteInput(input: QuoteInput) {
  const title = String(input?.title ?? "").trim();
  if (!title) return "Indiquez le chantier.";
  if (title.length > 200) return "Le nom du chantier est trop long (200 caractères au maximum).";
  if (String(input.clientName ?? "").trim().length > 200) return "Le nom du client est trop long (200 caractères au maximum).";
  if (String(input.clientAddress ?? "").trim().length > 500) return "L'adresse du client est trop longue (500 caractères au maximum).";
  const clientEmail = String(input.clientEmail ?? "").trim();
  if (clientEmail.length > 320) return "L'e-mail du client est trop long (320 caractères au maximum).";
  if (clientEmail && !isEmail(clientEmail)) return "L'e-mail du client n'est pas valide.";
  const description = String(input.description ?? "").trim();
  if (!description) return "Décrivez les travaux à faire.";
  if (description.length > 10_000) return "La description des travaux est trop longue (10 000 caractères au maximum).";
  return null;
}

/**
 * Devis sur plans : les plans sont déjà dans le stockage (plans/<entreprise>/<uuid>/…). Enregistre le devis
 * (« en cours »), puis lance la lecture des plans en tâche de fond. Tout refus supprime les plans déposés.
 */
export async function startQuote(companyId: string, input: QuoteInput): Promise<JobStart & { quoteId?: string }> {
  const { supabase, user } = await requireUser();
  const folder = String(input?.folder ?? "");
  if (!isPlanFolder(companyId, folder)) return { error: "Plans invalides : déposez-les à nouveau." };
  const admin = createAdminClient();
  let started = false;

  try {
    const invalid = checkQuoteInput(input);
    if (invalid) return { error: invalid };
    const listed = await listPlans(admin, folder);
    if ("error" in listed) return { error: listed.error };

    const [{ data: company }, { count }] = await Promise.all([
      supabase.from("companies").select("id").eq("id", companyId).maybeSingle(),
      supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", companyId),
    ]);
    if (!company) return { error: "Entreprise introuvable." };
    if (!count) return { error: "Bibliothèque de prix vide : ajoutez d'abord les prix de l'entreprise." };

    const { data: quote, error } = await supabase
      .from("quotes")
      .insert({
        company_id: companyId,
        title: String(input.title).trim(),
        client_name: String(input.clientName ?? "").trim() || null,
        client_address: String(input.clientAddress ?? "").trim() || null,
        client_email: String(input.clientEmail ?? "").trim() || null,
        description: String(input.description).trim(),
        plans_folder: folder,
        files: listed.plans.map((p) => ({ name: p.name, size: p.size })),
        created_by: user.id,
      })
      .select("id")
      .single();
    if (error || !quote) return { error: "Enregistrement du devis impossible." };

    // Seul l'identifiant du devis va dans la tâche : les noms des plans restent dans le devis, effacé avec lui.
    const result = await start("quote", { quoteId: quote.id });
    if (result.error) {
      await supabase.from("quotes").delete().eq("id", quote.id);
      return result;
    }
    started = true;
    revalidatePath(`/entreprises/${companyId}/devis`);
    return { ...result, quoteId: quote.id };
  } finally {
    // Devis non lancé : les plans ne seront jamais lus, on les retire tout de suite.
    if (!started) await removePlanFolder(admin, folder);
  }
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
      `${found} e-mail${found > 1 ? "s" : ""} trouvé${found > 1 ? "s" : ""} sur ${searched} bureau${searched > 1 ? "x" : ""} ; ${filled} brouillon${filled > 1 ? "s" : ""} complété${filled > 1 ? "s" : ""}.`,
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
  if (type === "quote") {
    const { positions = 0, missing = 0, skipped } = result as { positions?: number; missing?: number; skipped?: string };
    if (skipped) return skipped;
    return `Devis prêt : ${positions} poste${positions > 1 ? "s" : ""}${missing > 0 ? `, dont ${missing} sans prix` : ""}.`;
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

