"use server";

import { revalidatePath } from "next/cache";
import { addDays } from "@/documents/status";
import { FOLLOWUP_DAYS } from "@/followups/config";
import { requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { UUID_RE, isEmail } from "@/lib/validation";
import type { OfferContent } from "@/offers/draft";
import { commonMessageBlocker, draftSendBlocker, recordDraftSent, sendSavedDraft } from "@/offers/send";

export type DraftActionState = { error?: string; message?: string } | null;

const EDITABLE_TEXT = ["email_subject", "email_body", "cover_letter", "approach", "references_intro", "follow_up"] as const;
const STATUSES = ["brouillon", "pret", "envoye"];

/** Enregistre le brouillon ; avec intent=send (ou resend), l'envoie ensuite depuis l'adresse de l'entreprise. */
export async function saveDraft(draftId: string, _prev: DraftActionState, formData: FormData): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Brouillon introuvable." };
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, content, sent_at, outcome, next_action_on")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Brouillon introuvable." };
  const intent = formData.get("intent");
  const sending = intent === "send" || intent === "resend";
  // « Renvoyer » n'est demandé que par un éditeur ouvert sur un brouillon déjà parti. Un ancien onglet ouvert avant l'envoi
  // demande « send » : rien n'est écrit (son statut rouvrirait le brouillon) et rien ne repart.
  const resend = intent === "resend" && Boolean(draft.sent_at);
  if (intent === "send" && draft.sent_at) return { error: "Ce brouillon est déjà parti : rechargez la page pour le voir." };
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
  // Un brouillon jamais parti qu'on envoie reste ouvert jusqu'à l'e-mail : draft_readiness le juge avant l'envoi.
  const status = STATUSES.includes(formStatus) ? (sending && !draft.sent_at && formStatus === "envoye" ? "pret" : formStatus) : "brouillon";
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
  revalidateDraft(draft.project_id);
  if (!sending) return { message: "Enregistré." };

  // Envoi, uniquement sur action explicite de l'utilisateur (bouton « Valider et envoyer », ou « Renvoyer » s'il est déjà parti).
  const result = await sendSavedDraft(supabase, draftId, { resend });
  revalidateDraft(draft.project_id);
  return result;
}

/** « Valider et envoyer » directement depuis la liste « À valider », sans ouvrir le brouillon. */
export async function sendDraftFromList(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Brouillon introuvable." };
  const result = await sendSavedDraft(supabase, draftId);
  revalidateDraft();
  return result;
}

/**
 * « Oui, il est parti » (retour de la messagerie, À valider) : l'envoi est noté comme sendSavedDraft le note après l'e-mail,
 * seulement si le brouillon peut encore partir (draft_readiness) et qu'aucun message commun ne le couvre.
 */
export async function markDraftSent(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Brouillon introuvable." };
  const blocker = await draftSendBlocker(supabase, draftId);
  if (blocker) return { error: blocker };
  const { data: draft } = await supabase.from("offer_drafts").select("project_id, company_id").eq("id", draftId).maybeSingle();
  if (!draft) return { error: "Brouillon introuvable." };
  const common = await commonMessageBlocker(supabase, draft.project_id, draft.company_id);
  if (common) return { error: common };
  const result = await recordDraftSent(supabase, draftId);
  revalidatePath("/a-valider");
  revalidatePath("/suivi");
  revalidatePath("/", "layout");
  return result;
}

/** Écarte un brouillon : il quitte la liste « À valider » sans être envoyé. */
export async function ignoreDraft(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Brouillon introuvable." };
  const { error } = await supabase.from("offer_drafts").update({ status: "ignore" }).eq("id", draftId);
  revalidateDraft();
  return error ? { error: "Impossible d'écarter ce brouillon." } : { message: "Écarté." };
}

/** Pages qui listent ou comptent les brouillons ; « / » en mise en page : la pastille « À valider » de toutes les pages. */
function revalidateDraft(projectId?: string) {
  if (projectId) revalidatePath(`/projets/${projectId}`);
  revalidatePath("/a-valider");
  revalidatePath("/suivi");
  revalidatePath("/", "layout");
}
