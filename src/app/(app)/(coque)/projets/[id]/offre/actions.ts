"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";
import type { OfferContent } from "@/offers/draft";
import { CHAMP_LABELS, PLACEHOLDER_RE, remplirTrou, type TrouChamp } from "@/offers/holes";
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
