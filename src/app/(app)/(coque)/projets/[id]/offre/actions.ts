"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { remplirUnTrou } from "@/offers/trou";
import { commonMessageBlocker, draftSendBlocker, recordDraftSent, sendSavedDraft } from "@/offers/send";
import { confirmerNonConfirmee, ecarterBrouillon, enregistrerBrouillon, refusMarquee, renvoyerNonConfirmee } from "@/offers/brouillon";
import type { EtatLu } from "@/offers/etat-lu";

/** lu : après un enregistrement réussi, le nouvel état de l'offre (statut, date de modification) que l'éditeur renverra. */
export type DraftActionState = { error?: string; message?: string; lu?: EtatLu } | null;


/** Enregistre le brouillon ; avec intent=send (ou resend), l'envoie ensuite depuis l'adresse de l'entreprise. */
export async function saveDraft(draftId: string, _prev: DraftActionState, formData: FormData): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const { resultat, projectId } = await enregistrerBrouillon(supabase, draftId, formData);
  if (projectId) revalidateDraft(projectId);
  return resultat;
}

/** « Valider et envoyer » directement depuis la liste « À valider », sans ouvrir le brouillon. */
export async function sendDraftFromList(draftId: string, relance?: string | null): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Brouillon introuvable." };
  const result = await sendSavedDraft(supabase, draftId, { relance });
  revalidateDraft();
  return result;
}

/**
 * « Oui, il est parti » (retour de la messagerie, À valider) : l'envoi est noté comme sendSavedDraft le note après l'e-mail,
 * seulement si le brouillon peut encore partir (draft_readiness) et qu'aucun message commun ne le couvre.
 */
export async function markDraftSent(draftId: string, relance?: string | null): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId)) return { error: "Brouillon introuvable." };
  const blocker = await draftSendBlocker(supabase, draftId);
  if (blocker) return { error: blocker };
  const { data: draft } = await supabase.from("offer_drafts").select("project_id, company_id, status, sent_at, send_error, channel").eq("id", draftId).maybeSingle();
  if (!draft) return { error: "Brouillon introuvable." };
  // Une lettre par la poste se note postée dans « Courrier à poster » (« Oui, postée »), jamais comme un e-mail parti.
  if (draft.channel === "courrier") return { error: "Cette lettre part par la poste : marquez-la postée dans « Courrier à poster »." };
  // Une offre marquée « Envoi en cours » ne se note partie que par le bandeau (« Oui, il est parti »).
  const marquee = refusMarquee(draft);
  if (marquee) return { error: marquee };
  const common = await commonMessageBlocker(supabase, draft.project_id, draft.company_id);
  if (common) return { error: common };
  const result = await recordDraftSent(supabase, draftId, relance);
  revalidatePath("/a-valider");
  revalidatePath("/suivi");
  revalidatePath("/", "layout");
  return result;
}

/** Écarte un brouillon : il quitte la liste « À valider » sans être envoyé (jamais une offre marquée « Envoi en cours »). */
export async function ignoreDraft(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const resultat = await ecarterBrouillon(supabase, draftId);
  revalidateDraft();
  return resultat;
}

export type FillHoleState = { error?: string; message?: string; restants?: number };
/**
 * « Trou par trou » : remplit un passage à compléter d'un brouillon ouvert (tout crochet que la base rend, « [à compléter : …] »
 * comme « [Nom du signataire] »), ou retire un trou de signature (src/offers/trou.ts). restants : trous du brouillon après
 * l'écriture, relus dans draft_holes.
 */
export async function fillHole(
  draftId: string,
  trou: { champ: string; indice: number | null; rang: number; jeton: string },
  valeur: string,
  retirer?: boolean,
): Promise<FillHoleState> {
  const { supabase } = await requireUser();
  const r = await remplirUnTrou(supabase, draftId, trou, valeur, retirer);
  if (r.error || !r.ecrit) return { error: r.error };
  revalidatePath(`/projets/${r.ecrit.projectId}/offre/${r.ecrit.companyId}`);
  revalidatePath("/a-valider");
  revalidatePath("/");
  return { message: r.message, restants: r.restants };
}

/** Pages qui listent ou comptent les brouillons ; « / » en mise en page : la pastille « À valider » de toutes les pages. */
function revalidateDraft(projectId?: string) {
  if (projectId) revalidatePath(`/projets/${projectId}`);
  if (projectId) revalidatePath(`/chantiers/${projectId}`);
  revalidatePath("/a-valider");
  revalidatePath("/suivi");
  revalidatePath("/", "layout");
}

/** « Renvoyer » une offre dont l'envoi n'a pas été confirmé : l'e-mail repart tel qu'il est enregistré (src/offers/brouillon.ts). */
export async function renvoyerOffreNonConfirmee(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const { resultat, projectId } = await renvoyerNonConfirmee(supabase, draftId);
  if (projectId) revalidateDraft(projectId);
  return resultat;
}

/** « Oui, il est parti » (la copie est dans la boîte) : l'envoi est noté, la marque s'efface. */
export async function confirmerOffreEnvoyee(draftId: string): Promise<DraftActionState> {
  const { supabase } = await requireUser();
  const { resultat, projectId } = await confirmerNonConfirmee(supabase, draftId);
  if (projectId) revalidateDraft(projectId);
  return resultat;
}
