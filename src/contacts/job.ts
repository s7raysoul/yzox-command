import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import type { OfferContent } from "@/offers/draft";
import { isEmptyContent, readContactContent, type ContactContent } from "./content";
import { ContactDraftError, draftContact } from "./draft";
import type { RecipientKind } from "./resolve";
import { pourLeJournal } from "@/lib/journal";
import { IA_PAS_BRANCHEE } from "@/lib/ia";

type Admin = SupabaseClient<Database>;

const DRAFT_FAILED = "Rédaction impossible : réessayez.";

/** Brouillons que la décision « garder » du projet a mis de côté au profit du message commun (project_triage.undo.drafts). */
async function setAsideDraftIds(admin: Admin, projectId: string) {
  const { data } = await admin.from("project_triage").select("decision, undo").eq("project_id", projectId).maybeSingle();
  const undo = data?.decision === "garder" ? data.undo : null;
  const drafts = undo && typeof undo === "object" && !Array.isArray(undo) ? undo.drafts : null;
  if (!Array.isArray(drafts)) return new Set<string>();
  return new Set(drafts.flatMap((d) => (d && typeof d === "object" && !Array.isArray(d) && typeof d.id === "string" ? [d.id] : [])));
}

/**
 * Brouillon individuel non envoyé de la seule entreprise retenue (à valider, ou mis de côté par « On y va » au profit du
 * message commun) : son texte sert de message commun.
 */
async function unsentDraft(admin: Admin, projectId: string, companyId: string) {
  const [{ data }, setAside] = await Promise.all([
    admin
      .from("offer_drafts")
      .select("id, status, content, model")
      .eq("project_id", projectId)
      .eq("company_id", companyId)
      .eq("kind", "prise_de_contact")
      .in("status", ["brouillon", "pret", "ignore"])
      .maybeSingle(),
    setAsideDraftIds(admin, projectId),
  ]);
  // Un brouillon écarté à la main a été rejeté : seul celui que « On y va » vient de mettre de côté est repris.
  if (data?.status === "ignore" && !setAside.has(data.id)) return null;
  const content = data?.content as unknown as Partial<OfferContent> | undefined;
  if (!data || !content?.email_body?.trim()) return null;
  return {
    content: {
      email_subject: content.email_subject ?? "",
      email_body: content.email_body,
      cover_letter: content.cover_letter ?? "",
      call_script: "",
      missing_info: Array.isArray(content.missing_info) ? content.missing_info : [],
    } satisfies ContactContent,
    model: data.model,
  };
}

/**
 * Tâche « contact » : rédige le message commun d'un projet gardé au tri (statut « preparation » ou « erreur »), ou reprend
 * le brouillon non envoyé quand une seule entreprise est retenue. Rien n'est envoyé. Un message annulé pendant la
 * rédaction (ligne supprimée ou écartée) n'est jamais réécrit.
 */
export async function runContactJob(admin: Admin, projectId: string) {
  const { data: contact, error } = await admin
    .from("project_contacts")
    .select("id, lead_company_id, company_ids, content, recipient_kind, recipient_name")
    .eq("project_id", projectId)
    .in("status", ["preparation", "erreur"])
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!contact) return { skipped: "Aucun message commun à rédiger pour ce projet." };

  try {
    const [{ data: project }, { data: companies }, { data: analysis }, { data: matches }] = await Promise.all([
      admin.from("projects").select("*").eq("id", projectId).maybeSingle(),
      admin.from("companies").select("*").in("id", contact.company_ids),
      admin.from("project_analyses").select("summary").eq("project_id", projectId).maybeSingle(),
      admin.from("project_matches").select("company_id, reason").eq("project_id", projectId).in("company_id", contact.company_ids),
    ]);
    if (!project) throw new ContactDraftError("Projet introuvable.");

    // Une entreprise désactivée depuis le tri est retirée ; si c'était la signataire, la suivante prend sa place.
    const byId = new Map((companies ?? []).map((c) => [c.id, c]));
    const ordered = [contact.lead_company_id, ...contact.company_ids.filter((id) => id !== contact.lead_company_id)];
    const active = ordered.flatMap((id) => {
      const company = byId.get(id);
      return company?.is_active ? [company] : [];
    });
    if (active.length === 0) throw new ContactDraftError("Aucune entreprise active pour ce message : choisissez-en une autre.");
    const reasons = new Map((matches ?? []).map((m) => [m.company_id, m.reason]));

    // Brouillon repris seulement à la première préparation : « Régénérer » demande toujours un nouveau texte.
    const reused =
      active.length === 1 && isEmptyContent(readContactContent(contact.content))
        ? await unsentDraft(admin, projectId, active[0].id)
        : null;
    let result: { content: ContactContent; model: string | null; usage: { input: number; output: number } | null };
    if (reused) {
      result = { ...reused, usage: null };
    } else {
      if (!process.env.ANTHROPIC_API_KEY) throw new ContactDraftError(IA_PAS_BRANCHEE);
      result = await draftContact({
        project,
        analysisSummary: analysis?.summary ?? null,
        companies: active.map((company) => ({ company, matchReason: reasons.get(company.id) ?? null })),
        recipientKind: (contact.recipient_kind as RecipientKind | null) ?? null,
        recipientName: contact.recipient_name,
      });
    }

    const { data: updated, error: updateError } = await admin
      .from("project_contacts")
      .update({
        content: result.content as unknown as NonNullable<Json>,
        model: result.model,
        input_tokens: result.usage?.input ?? null,
        output_tokens: result.usage?.output ?? null,
        status: "pret",
        error: null,
        lead_company_id: active[0].id,
        company_ids: active.map((c) => c.id),
      })
      .eq("id", contact.id)
      .in("status", ["preparation", "erreur"])
      .select("id");
    if (updateError) throw new Error(updateError.message);
    if (!updated?.length) return { skipped: "Message annulé pendant la rédaction." };
    return { contactId: contact.id, reused: Boolean(reused) };
  } catch (e) {
    const message =
      e instanceof Anthropic.APIError
        ? `Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.`
        : e instanceof ContactDraftError
          ? e.message
          : DRAFT_FAILED;
    if (message === DRAFT_FAILED) console.error("Message commun :", pourLeJournal(e));
    await admin
      .from("project_contacts")
      .update({ status: "erreur", error: message })
      .eq("id", contact.id)
      .in("status", ["preparation", "erreur"]);
    throw new Error(message);
  }
}
