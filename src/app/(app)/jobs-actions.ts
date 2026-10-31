"use server";

import { revalidatePath } from "next/cache";
import { PRICE_BUCKET } from "@/estimates/library";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";
import { startJob, type JobType } from "@/jobs/run";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_QUOTE_COMPANIES, planFolder } from "@/quotes/limits";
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
 * Devis sur plans pour une ou plusieurs entreprises : les plans sont déjà dans le stockage, dans le dossier de la première
 * (plans/<entreprise>/<uuid>/…). Une seule entreprise : son devis lit ce dossier. Plusieurs : chacune reçoit sa copie des
 * plans et son devis « en cours » (reliés par group_id), puis les lectures partent et le dossier déposé est supprimé.
 * Tout refus supprime les plans déposés, les copies et les devis déjà enregistrés.
 */
export async function startQuotes(companyIds: string[], input: QuoteInput): Promise<{ quoteIds?: string[]; error?: string }> {
  const { supabase, user } = await requireUser();
  const ids = Array.isArray(companyIds) ? companyIds.map(String) : [];
  const folder = String(input?.folder ?? "");
  // Chemin vérifié avant tout : un dossier qui n'est pas celui de la première entreprise n'est jamais supprimé.
  if (ids.length === 0 || !isPlanFolder(ids[0], folder)) return { error: "Plans invalides : déposez-les à nouveau." };
  const admin = createAdminClient();
  const single = ids.length === 1;
  const copies: string[] = [];
  const created: { quoteId: string; folder: string }[] = [];
  // Devis gardés : lecture lancée, ou passés en échec quand une autre lecture du groupe était déjà partie.
  const kept = new Set<string>();

  try {
    if (ids.some((id) => !UUID_RE.test(id)) || new Set(ids).size !== ids.length) return { error: "Entreprise introuvable." };
    if (ids.length > MAX_QUOTE_COMPANIES) return { error: `${MAX_QUOTE_COMPANIES} entreprises au maximum.` };
    const invalid = checkQuoteInput(input);
    if (invalid) return { error: invalid };
    // Vérifiée avant les copies : sans clé, aucune lecture ne partirait.
    if (!process.env.ANTHROPIC_API_KEY) return { error: "Clé API Anthropic manquante." };
    const listed = await listPlans(admin, folder);
    if ("error" in listed) return { error: listed.error };

    const [{ data: companies }, counts] = await Promise.all([
      supabase.from("companies").select("id, name").in("id", ids),
      Promise.all(ids.map((id) => supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", id))),
    ]);
    const names = new Map((companies ?? []).map((c) => [c.id, c.name]));
    if (ids.some((id) => !names.has(id))) return { error: "Entreprise introuvable." };
    const empty = ids.findIndex((_, i) => !counts[i].count);
    if (empty >= 0) {
      return {
        error: single
          ? "Bibliothèque de prix vide : ajoutez d'abord les prix de l'entreprise."
          : `Bibliothèque de prix vide pour ${names.get(ids[empty])} : ajoutez d'abord ses prix ou décochez-la.`,
      };
    }

    const storage = admin.storage.from(PRICE_BUCKET);
    const groupId = single ? null : crypto.randomUUID();
    for (const companyId of ids) {
      // Chaque lecture supprime son dossier dès qu'elle a fini : chaque entreprise lit donc sa propre copie.
      let target = folder;
      if (!single) {
        target = planFolder(companyId, crypto.randomUUID());
        copies.push(target);
        const copied = await Promise.all(listed.plans.map((p) => storage.copy(p.path, `${target}/${p.name}`)));
        if (copied.some((c) => c.error)) return { error: "Copie des plans impossible : réessayez." };
      }
      const { data: quote, error } = await supabase
        .from("quotes")
        .insert({
          company_id: companyId,
          title: String(input.title).trim(),
          client_name: String(input.clientName ?? "").trim() || null,
          client_address: String(input.clientAddress ?? "").trim() || null,
          client_email: String(input.clientEmail ?? "").trim() || null,
          description: String(input.description).trim(),
          plans_folder: target,
          files: listed.plans.map((p) => ({ name: p.name, size: p.size })),
          group_id: groupId,
          created_by: user.id,
        })
        .select("id")
        .single();
      if (error || !quote) return { error: "Enregistrement du devis impossible." };
      created.push({ quoteId: quote.id, folder: target });
    }

    // Seul l'identifiant du devis va dans la tâche : les noms des plans restent dans le devis, effacé avec lui.
    for (const { quoteId, folder: target } of created) {
      const result = await start("quote", { quoteId });
      if (!result.error) {
        kept.add(quoteId);
        continue;
      }
      if (kept.size === 0) return result;
      // Une lecture du groupe est déjà partie : ce devis reste, en échec, pour que l'équipe le voie parmi les devis liés.
      await admin.from("quotes").update({ status: "error", error: result.error, plans_folder: null }).eq("id", quoteId);
      await removePlanFolder(admin, target);
      kept.add(quoteId);
    }
    for (const companyId of ids) revalidatePath(`/entreprises/${companyId}/devis`);
    return { quoteIds: created.map((c) => c.quoteId) };
  } finally {
    // Devis non lancés : supprimés avec leurs plans, qui ne seront jamais lus. Le dossier déposé n'est gardé que s'il est lu.
    const dropped = created.filter((c) => !kept.has(c.quoteId)).map((c) => c.quoteId);
    if (dropped.length > 0) await supabase.from("quotes").delete().in("id", dropped);
    const live = new Set(created.filter((c) => kept.has(c.quoteId)).map((c) => c.folder));
    for (const f of new Set([folder, ...copies])) {
      if (!live.has(f)) await removePlanFolder(admin, f);
    }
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

