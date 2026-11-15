"use server";

import { revalidatePath } from "next/cache";
import { addDays } from "@/documents/status";
import { FOLLOWUP_DAYS } from "@/followups/config";
import { requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { UUID_RE, isEmail } from "@/lib/validation";
import type { OfferContent } from "@/offers/draft";
import { CHAMP_LABELS, PLACEHOLDER_RE, remplirTrou, type TrouChamp } from "@/offers/holes";
import { commonMessageBlocker, confirmerEnvoi, draftSendBlocker, envoiNonConfirme, recordDraftSent, sendSavedDraft } from "@/offers/send";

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

export type FillHoleState = { error?: string; message?: string; restants?: number };

// Un libellé de trou va jusqu'à 435 caractères dans la base : le jeton et la réponse sont bornés bien au-delà.
const MAX_TEXTE = 2000;
const JETON_SEUL_RE = new RegExp(`^(?:${PLACEHOLDER_RE.source})$`, "i");
const JETON_DEDANS_RE = new RegExp(PLACEHOLDER_RE.source, "i");

/**
 * « Trou par trou » : remplit un trou « [à compléter] » d'un brouillon ouvert avec la réponse, ou retire un trou de signature
 * (retirer : l'e-mail et la lettre ajoutent déjà la signature de la fiche). Le trou est désigné comme dans draft_holes
 * (champ, indice, rang, jeton) ; le contenu n'est écrit que s'il n'a pas changé depuis sa lecture (updated_at).
 * restants : trous du brouillon après l'écriture, relus dans draft_holes.
 */
export async function fillHole(
  draftId: string,
  trou: { champ: string; indice: number | null; rang: number; jeton: string },
  valeur: string,
  retirer?: boolean,
): Promise<FillHoleState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Brouillon introuvable." };
  if (!trou || typeof trou !== "object") return { error: "Trou introuvable : rechargez la page." };
  const champ = trou.champ as TrouChamp;
  const indice = trou.indice ?? null;
  if (
    typeof champ !== "string" ||
    !Object.hasOwn(CHAMP_LABELS, champ) ||
    (indice !== null && !(Number.isInteger(indice) && indice >= 0)) ||
    !(Number.isInteger(trou.rang) && trou.rang >= 1) ||
    typeof trou.jeton !== "string" ||
    trou.jeton.length > MAX_TEXTE ||
    !trou.jeton.startsWith("[") ||
    !JETON_SEUL_RE.test(trou.jeton)
  ) {
    return { error: "Trou introuvable : rechargez la page." };
  }
  if (typeof valeur !== "string") return { error: "Écrivez la réponse." };
  const reponse = valeur.trim();
  if (!retirer) {
    if (!reponse) return { error: "Écrivez la réponse." };
    if (reponse.length > MAX_TEXTE) return { error: "La réponse est trop longue (2'000 caractères au plus)." };
  }
  if (JETON_DEDANS_RE.test(reponse)) return { error: "Écrivez la réponse, pas un nouveau trou." };
  const cible = { champ, indice, rang: trou.rang, jeton: trou.jeton };

  if (retirer) {
    // Seule une formule de signature se retire (draft_holes la reconnaît) : un autre trou demande sa réponse.
    const { data: holes, error } = await supabase.rpc("draft_holes", { p_draft: draftId });
    if (error) return { error: "Vérification du trou impossible : réessayez." };
    const signature = (holes ?? []).some(
      (h) => h.champ === champ && (h.indice ?? null) === indice && h.rang === trou.rang && h.jeton === trou.jeton && h.champ_fiche === "signature",
    );
    if (!signature) return { error: "Ce trou ne se retire pas : écrivez la réponse." };
  }

  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, status, content, updated_at")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Brouillon introuvable." };
  if (draft.status !== "brouillon" && draft.status !== "pret") return { error: "Ce brouillon n'est plus ouvert." };
  const content = remplirTrou(draft.content as unknown as OfferContent, cible, reponse, { retirer: Boolean(retirer) });
  if (!content) return { error: "Ce trou a changé entre-temps : rechargez la page." };

  const { data: written, error } = await supabase
    .from("offer_drafts")
    .update({ content: content as unknown as NonNullable<Json> })
    .eq("id", draftId)
    .eq("updated_at", draft.updated_at)
    .select("id");
  if (error) return { error: "Enregistrement impossible : réessayez." };
  if (!written?.length) return { error: "Le brouillon a changé entre-temps : rechargez la page." };

  revalidatePath(`/projets/${draft.project_id}/offre/${draft.company_id}`);
  revalidatePath("/a-valider");
  revalidatePath("/");
  const { data: left } = await supabase.rpc("draft_holes", { p_draft: draftId });
  return { message: retirer ? "Trou retiré." : "Trou rempli.", restants: left?.length ?? undefined };
}

/** Pages qui listent ou comptent les brouillons ; « / » en mise en page : la pastille « À valider » de toutes les pages. */
function revalidateDraft(projectId?: string) {
  if (projectId) revalidatePath(`/projets/${projectId}`);
  if (projectId) revalidatePath(`/chantiers/${projectId}`);
  revalidatePath("/a-valider");
  revalidatePath("/suivi");
  revalidatePath("/", "layout");
}

/** Une offre dont l'envoi n'a jamais été confirmé (marque restée plus de cinq minutes) : son chantier, ou null sinon. */
async function nonConfirmee(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], draftId: string) {
  if (!UUID_RE.test(draftId)) return null;
  const { data } = await supabase.from("offer_drafts").select("project_id, status, send_error, sent_at").eq("id", draftId).maybeSingle();
  return data && envoiNonConfirme(data) ? data.project_id : null;
}

/** « Renvoyer » une offre dont l'envoi n'a pas été confirmé : l'e-mail repart tel qu'il est enregistré. */
export async function renvoyerOffreNonConfirmee(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const projectId = await nonConfirmee(supabase, draftId);
  if (!projectId) return { error: "Cette offre n'attend plus de confirmation : rechargez la page." };
  const result = await sendSavedDraft(supabase, draftId, { resend: true });
  revalidateDraft(projectId);
  return result;
}

/** « Oui, il est parti » (la copie est dans la boîte) : l'envoi est noté, la marque s'efface. */
export async function confirmerOffreEnvoyee(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const projectId = await nonConfirmee(supabase, draftId);
  if (!projectId) return { error: "Cette offre n'attend plus de confirmation : rechargez la page." };
  const result = await confirmerEnvoi(supabase, draftId);
  revalidateDraft(projectId);
  return result;
}
