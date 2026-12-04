import type { SupabaseClient } from "@supabase/supabase-js";
import { refusEnvoiNePlusContacter } from "@/architects/ne-plus-contacter";
import { contactMailto } from "@/contacts/content";
import { confirmFollowUpSent, refusCrochetsDeRelance, sendFollowUp } from "@/followups/send";
import type { Database } from "@/lib/database.types";
import { ecritsDeLaRelance, refusDesCrochets, refusEssaiDeLaLettre } from "./crochets";
import { ENVOI_EN_COURS, etatEnvoi } from "./texte-envoi";
import { signatureBlock } from "./emails";
import { APRES_COUP } from "@/followups/apres-coup";

// Relancer depuis l'écran de la lettre (lot 4) : la relance proposée (follow_ups à valider, écrite par la tâche du matin), puis,
// sur un geste confirmé, son envoi par le chemin existant des relances (src/followups/send.ts, inchangé : rien de nouveau dans
// ce qui part). Jamais de relance par e-mail pour une lettre par la poste ou par téléphone.

type Client = SupabaseClient<Database>;

export type RelanceProposee = {
  id: string;
  objet: string;
  texte: string;
  destinataire: string | null;
  /** « sans_reponse » ou « permis_delivre ». */
  raison: string;
  /** Proposée le (écrite par la tâche du matin). */
  proposeeLe: string;
};

export type EtatRelance = {
  /** La relance à valider, ou null (aucune pour l'instant). */
  relance: RelanceProposee | null;
  /** La date de relance de la lettre (next_action_on). */
  relanceLe: string | null;
  /** La relance peut partir par e-mail (lettre partie par e-mail). */
  parEmail: boolean;
  /** Pourquoi elle ne peut pas partir par e-mail (poste, téléphone) ; null sinon. */
  raison: string | null;
  /** L'envoi n'est pas réglé pour l'entreprise : le lien pour l'ouvrir dans la messagerie (puis « Oui, elle est partie »). */
  lienMessagerie: { href: string; copyText: string | null } | null;
  /**
   * Une relance réservée dont l'envoi n'est pas confirmé : « en_cours » (moins de cinq minutes, aucun geste) ou « non_confirme »
   * (« Oui, elle est partie » : { confirmer } ; « Renvoyer » : { renvoyer }) ; null sinon.
   */
  envoiEnSuspens: { id: string; etat: "en_cours" | "non_confirme" } | null;
};

export const PAS_PAR_EMAIL_RELANCE = "Cette lettre est partie par la poste ou par téléphone : relancez par courrier ou par téléphone, pas par e-mail.";

/** La relance proposée pour cette lettre, et si elle peut partir par e-mail (envoiRegle : l'envoi est réglé pour l'entreprise). */
export async function relanceDeLaLettre(supabase: Client, draftId: string, envoiRegle: (companyId: string) => boolean): Promise<EtatRelance | { error: string }> {
  const { data: d } = await supabase.from("offer_drafts").select("id, kind, status, channel, sent_via, next_action_on, project_id, company_id, content, recipient_kind, recipient_name, recipient_address, companies(*)").eq("id", draftId).maybeSingle();
  if (!d) return { error: "Lettre introuvable." };
  if (d.status !== "envoye") return { error: "Cette lettre n'est pas encore partie : rien à relancer." };
  const parEmail = (!d.channel || d.channel === "email") && d.sent_via !== "courrier" && d.sent_via !== "telephone";
  const { data: f, error } = await supabase
    .from("follow_ups")
    .select("id, subject, body, recipient_email, reason, created_at")
    .eq("draft_id", draftId)
    .eq("status", "a_valider")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return { error: "Lecture de la relance impossible : réessayez." };
  // « Ne plus contacter » : une relance préparée avant la marque ne se montre pas (ni son adresse, ni son lien) ; la raison est dite.
  const marque = f ? await refusEnvoiNePlusContacter(supabase, { projectId: d.project_id, kind: d.kind, recipientKind: d.recipient_kind, email: f.recipient_email }) : null;
  if (marque) return { relance: null, relanceLe: d.next_action_on, parEmail, raison: marque, lienMessagerie: null, envoiEnSuspens: null };
  const relance = f ? { id: f.id, objet: f.subject, texte: f.body, destinataire: f.recipient_email, raison: f.reason, proposeeLe: f.created_at } : null;
  let lienMessagerie: EtatRelance["lienMessagerie"] = null;
  // Une lettre d'essai (refusEssaiDeLaLettre) : sa relance ne part pas, aucun lien de messagerie n'est proposé.
  if (relance && parEmail && d.companies && !envoiRegle(d.company_id) && !refusEssaiDeLaLettre(d) && !refusDesCrochets(ecritsDeLaRelance(relance.objet, relance.texte, null), signatureBlock(d.companies))) {
    // Comme sendFollowUp : le texte, puis la signature de l'entreprise.
    const texte = `${relance.texte}\n\n${signatureBlock(d.companies)}`;
    const lien = contactMailto(relance.destinataire, relance.objet, texte);
    lienMessagerie = { href: lien.href, copyText: lien.full ? null : texte };
  }
  const { data: suspens } = await supabase
    .from("follow_ups")
    .select("id, status, sent_at, send_error")
    .eq("draft_id", draftId)
    .eq("status", "envoye")
    .eq("send_error", ENVOI_EN_COURS)
    .limit(1)
    .maybeSingle();
  const etat = suspens ? etatEnvoi(suspens) : null;
  const envoiEnSuspens = suspens && etat ? { id: suspens.id, etat } : null;
  return { relance, relanceLe: d.next_action_on, parEmail, raison: parEmail ? null : PAS_PAR_EMAIL_RELANCE, lienMessagerie, envoiEnSuspens };
}

/**
 * Envoie la relance proposée de cette lettre, sur un geste confirmé, par sendFollowUp (réservée avant l'e-mail ; ses refus
 * valent : déjà partie, écartée, caduque, lettre par la poste, sans destinataire). Refusée aussi quand la relance n'est pas
 * celle de cette lettre ou garde un crochet. « renvoyer » / « confirmer » : une relance dont l'envoi n'est pas confirmé.
 */
export async function envoyerRelanceDeLaLettre(
  supabase: Client,
  draftId: string,
  followUpId: string,
  geste: "envoyer" | "renvoyer" | "confirmer" = "envoyer",
): Promise<{ error?: string; message?: string }> {
  const { data: f } = await supabase.from("follow_ups").select("id, draft_id").eq("id", followUpId).maybeSingle();
  if (!f || f.draft_id !== draftId) return { error: APRES_COUP.introuvable };
  // « Oui, elle est partie » : rien ne part.
  if (geste === "confirmer") return confirmFollowUpSent(supabase, followUpId);
  // Le refus des crochets est fait par sendFollowUp, sur le texte qu'il vient de lire.
  return sendFollowUp(supabase, followUpId, { renvoi: geste === "renvoyer" });
}

/**
 * Le refus des crochets pour une relance (lettre ou devis) : son objet, son texte (sans le repère du lien d'acceptation) et la
 * signature de la fiche de l'entreprise, ce que sendFollowUp enverrait ; null : rien ne s'y oppose.
 */
export async function refusCrochetsDeLaRelance(supabase: Client, followUpId: string): Promise<string | null> {
  const { data: f } = await supabase
    .from("follow_ups")
    .select("subject, body, quote_id, offer_drafts(companies(*)), quotes(companies(*))")
    .eq("id", followUpId)
    .maybeSingle();
  if (!f) return null;
  const company = f.offer_drafts?.companies ?? f.quotes?.companies ?? null;
  return refusCrochetsDeRelance(f, company ? signatureBlock(company) : null);
}
