"use server";

import { revalidatePath } from "next/cache";
import { addDays } from "@/documents/status";
import { FOLLOWUP_DAYS } from "@/followups/config";
import { requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { isEmail } from "@/lib/validation";
import type { OfferContent } from "@/offers/draft";
import { commonMessageBlocker, sendSavedDraft } from "@/offers/send";

export type DraftActionState = { error?: string; message?: string } | null;

const EDITABLE_TEXT = ["email_subject", "email_body", "cover_letter", "approach", "references_intro", "follow_up"] as const;
const STATUSES = ["brouillon", "pret", "envoye"];

/** Enregistre le brouillon ; avec intent=send, l'envoie ensuite depuis l'adresse de l'entreprise. */
export async function saveDraft(draftId: string, _prev: DraftActionState, formData: FormData): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, content, sent_at, outcome, next_action_on")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Brouillon introuvable." };
  const sending = formData.get("intent") === "send";
  const recipient = String(formData.get("recipient_email") ?? "").trim() || null;
  if (recipient && !isEmail(recipient)) return { error: "L'adresse du destinataire n'est pas valide." };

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
  const formStatus = String(formData.get("status") ?? "brouillon");
  const status = STATUSES.includes(formStatus) ? formStatus : "brouillon";
  // Marqué « Envoyé » à la main (messagerie personnelle, dépôt sur simap) : le suivi commercial démarre aussi, avec sa
  // prochaine action comme pour un envoi depuis l'application.
  const now = new Date().toISOString();
  const markedSent = !sending && status === "envoye" && !draft.sent_at;
  if (markedSent) {
    const blocker = await commonMessageBlocker(supabase, draft.project_id, draft.company_id);
    if (blocker) return { error: blocker };
  }
  const nextAction = draft.next_action_on ? {} : { next_action_on: addDays(todayZurich(), FOLLOWUP_DAYS) };

  const { error } = await supabase
    .from("offer_drafts")
    .update({
      content: content as unknown as NonNullable<Json>,
      status,
      recipient_email: recipient,
      ...(markedSent ? { sent_at: now, ...(draft.outcome ? {} : { outcome: "en_attente", outcome_updated_at: now }), ...nextAction } : {}),
    })
    .eq("id", draftId);
  if (error) return { error: "Enregistrement impossible." };
  revalidatePath(`/projets/${draft.project_id}`);
  revalidatePath("/a-valider");
  revalidatePath("/suivi");
  if (!sending) return { message: "Enregistré." };

  // Envoi, uniquement sur action explicite de l'utilisateur (bouton « Valider et envoyer »).
  const result = await sendSavedDraft(supabase, draftId);
  revalidatePath(`/projets/${draft.project_id}`);
  revalidatePath("/a-valider");
  revalidatePath("/suivi");
  return result;
}

/** « Valider et envoyer » directement depuis la liste « À valider », sans ouvrir le brouillon. */
export async function sendDraftFromList(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const result = await sendSavedDraft(supabase, draftId);
  revalidatePath("/a-valider");
  revalidatePath("/suivi");
  return result;
}

/** Écarte un brouillon : il quitte la liste « À valider » sans être envoyé. */
export async function ignoreDraft(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("offer_drafts").update({ status: "ignore" }).eq("id", draftId);
  revalidatePath("/a-valider");
  return error ? { error: "Impossible d'écarter ce brouillon." } : { message: "Écarté." };
}
