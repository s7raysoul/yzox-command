import type { SupabaseClient } from "@supabase/supabase-js";
import { contactMailto } from "@/contacts/content";
import type { Database } from "@/lib/database.types";
import { PAS_PAR_EMAIL } from "./canal";
import { refusDesCrochets, textesQuiPartent } from "./crochets";
import { refusCarteAuDepart } from "@/companies/carte-depart";
import type { FicheCarte } from "@/companies/carte";
import type { OfferContent, OfferKind } from "./draft";
import { emailSelonLaCivilite } from "./civilite";
import { outgoingEmail, signatureBlock } from "./emails";
import { draftSendBlocker } from "./send";

// « Ouverte dans la messagerie le … » (lot 4) : la lettre ouverte dans la messagerie du patron, pas encore dite partie, passe
// dans « Est-elle partie ? » (lettres_et_offres). La base pose la date (lettre_ouverte_messagerie, la première date gardée) ;
// « Oui, il est parti » la fait sortir. Rien n'est envoyé.

type Client = SupabaseClient<Database>;

const PHRASES: Record<string, string> = {
  "42501": "Ce geste est réservé à l'équipe : reconnectez-vous, puis réessayez.",
  P0002: "Cette lettre ou cette offre n'existe plus : rechargez la page.",
};

/** Pose (ouverte vrai) ou retire la marque « ouverte dans la messagerie ». Les refus de la base sont dits en clair. */
export async function noterOuverteMessagerie(
  supabase: Client,
  draftId: string,
  ouverte = true,
): Promise<{ error?: string; ouverteLe?: string | null; deja?: boolean }> {
  const { data, error } = await supabase.rpc("lettre_ouverte_messagerie", { p_draft: draftId, p_ouverte: ouverte });
  if (error) {
    // 55000 : la phrase de la base (« Cette lettre est déjà partie. », « Cette lettre a été écartée. »).
    if (error.code === "55000" && error.message) return { error: error.message };
    return { error: PHRASES[error.code ?? ""] ?? "Enregistrement impossible : réessayez." };
  }
  const r = (data ?? {}) as { ouverte_messagerie_le?: string | null; deja?: boolean };
  return { ouverteLe: r.ouverte_messagerie_le ?? null, deja: r.deja === true };
}

/**
 * Le lien « Ouvrir dans ma messagerie » d'une lettre par e-mail ou des questions d'une offre, fabriqué ici (jamais à l'écran) :
 * l'e-mail tel qu'il partirait (objet, texte, signature : outgoingEmail). Refusé, avec la raison, quand la lettre ne peut pas
 * partir (draftSendBlocker : trous, fenêtre, message commun…), ne part pas par e-mail, ou garde un crochet. copyText : le texte
 * à coller quand le lien ne peut porter que l'objet (trop long).
 */
export async function lienDeMessagerie(
  supabase: Client,
  draftId: string,
): Promise<{ href: string; copyText: string | null } | { error: string }> {
  const { data: d } = await supabase.from("offer_drafts").select("kind, channel, content, recipient_email, recipient_name, recipient_civilite, projects(*), companies(*)").eq("id", draftId).maybeSingle();
  if (!d?.projects || !d.companies) return { error: "Lettre introuvable." };
  if (d.channel && d.channel !== "email") return { error: PAS_PAR_EMAIL };
  const bloque = await draftSendBlocker(supabase, draftId);
  if (bloque) return { error: bloque };
  // La formule d'appel et la politesse suivent la civilité choisie du destinataire (à la mise en page : le texte gardé ne change pas).
  const email = outgoingEmail(d.kind as OfferKind, emailSelonLaCivilite(d), d.projects, d.companies);
  if (!email) return { error: "Aucune question à envoyer." };
  const carte = d.kind === "prise_de_contact" ? refusCarteAuDepart(d.companies as unknown as FicheCarte, "email") : null;
  if (carte) return { error: carte };
  const crochets = refusDesCrochets(textesQuiPartent(d.kind, "email", d.content as unknown as OfferContent), signatureBlock(d.companies));
  if (crochets) return { error: crochets };
  const link = contactMailto(d.recipient_email, email.subject, email.text);
  return { href: link.href, copyText: link.full ? null : email.text };
}
