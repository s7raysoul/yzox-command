"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { sendCompanyEmail } from "@/mail/send";
import { createDraft, prepareTopDrafts } from "@/offers/create";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { outgoingEmail } from "@/offers/emails";

export type DraftActionState = { error?: string; message?: string } | null;

export async function generateDraft(projectId: string, companyId: string): Promise<DraftActionState> {
  const { supabase, user } = await requireUser();
  if (!process.env.ANTHROPIC_API_KEY) return { error: "Clé API Anthropic manquante dans .env.local." };

  const result = await createDraft(supabase, projectId, companyId, user.id);
  if (result.error) return { error: result.error };
  revalidatePath(`/projets/${projectId}`);
  revalidatePath("/a-valider");
  redirect(`/projets/${projectId}/offre/${companyId}`);
}

export async function prepareDrafts(): Promise<DraftActionState> {
  const { supabase, user } = await requireUser();
  if (!process.env.ANTHROPIC_API_KEY) return { error: "Clé API Anthropic manquante dans .env.local." };

  const { created, errors, remaining } = await prepareTopDrafts(supabase, user.id);
  revalidatePath("/a-valider");
  if (created === 0 && errors.length === 0) return { message: "Aucun nouveau projet très pertinent à préparer." };
  const parts = [`${created} brouillon${created > 1 ? "s" : ""} préparé${created > 1 ? "s" : ""}.`];
  if (remaining > 0) parts.push(`${remaining} autres au prochain clic.`);
  if (errors.length > 0) parts.push(`${errors.length} en échec.`);
  return { message: parts.join(" "), error: errors.length > 0 && created === 0 ? errors[0] : undefined };
}

const EDITABLE_TEXT = ["email_subject", "email_body", "cover_letter", "approach", "references_intro", "follow_up"] as const;
const STATUSES = ["brouillon", "pret", "envoye"];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Enregistre le brouillon ; avec intent=send, l'envoie ensuite depuis l'adresse de l'entreprise. */
export async function saveDraft(draftId: string, _prev: DraftActionState, formData: FormData): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, kind, content, projects(*), companies(*)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Brouillon introuvable." };
  const sending = formData.get("intent") === "send";
  const recipient = String(formData.get("recipient_email") ?? "").trim() || null;
  if (recipient && !EMAIL.test(recipient)) return { error: "L'adresse du destinataire n'est pas valide." };

  const content = { ...(draft.content as unknown as OfferContent) };
  for (const field of EDITABLE_TEXT) {
    const value = formData.get(field);
    if (typeof value === "string") content[field] = value.trim();
  }
  const questions = formData.get("questions");
  if (typeof questions === "string") {
    content.questions = questions
      .split("\n")
      .map((q) => q.trim())
      .filter(Boolean);
  }
  const status = String(formData.get("status") ?? "brouillon");

  const { error } = await supabase
    .from("offer_drafts")
    .update({
      content: content as unknown as NonNullable<Json>,
      status: STATUSES.includes(status) ? status : "brouillon",
      recipient_email: recipient,
    })
    .eq("id", draftId);
  if (error) return { error: "Enregistrement impossible." };
  revalidatePath(`/projets/${draft.project_id}`);
  revalidatePath("/a-valider");
  if (!sending) return { message: "Enregistré." };

  // Envoi, uniquement sur action explicite de l'utilisateur (bouton « Valider et envoyer »).
  if (!recipient) return { error: "Indiquez l'adresse du destinataire." };
  if (!draft.projects || !draft.companies) return { error: "Projet ou entreprise introuvable." };
  const email = outgoingEmail(draft.kind as OfferKind, content, draft.projects, draft.companies);
  if (!email) return { error: "Aucune question à envoyer." };
  try {
    await sendCompanyEmail(draft.company_id, { to: recipient, ...email });
  } catch (e) {
    const message = (e as Error).message;
    await supabase.from("offer_drafts").update({ send_error: message }).eq("id", draftId);
    return { error: `Envoi impossible : ${message}` };
  }
  await supabase
    .from("offer_drafts")
    .update({ status: "envoye", sent_at: new Date().toISOString(), send_error: null })
    .eq("id", draftId);
  revalidatePath(`/projets/${draft.project_id}`);
  revalidatePath("/a-valider");
  return { message: `Envoyé à ${recipient}.` };
}
