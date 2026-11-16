// Contenu du message commun d'un chantier (project_contacts.content) et règles partagées par l'envoi, l'éditeur et le plateau
// « Prêts à partir ». Module sans dépendance serveur : les composants client peuvent l'importer.
import { PLACEHOLDER_RE as PASSAGE_RE } from "@/offers/holes";
import type { Json, Tables } from "@/lib/database.types";
import { signatureBlock } from "@/offers/emails";
import type { SendVia } from "./next-action";

export type ContactContent = {
  email_subject: string;
  email_body: string;
  cover_letter: string;
  call_script: string;
  missing_info: string[];
};

/** Contenu lu en base, champs absents à vide : un message en préparation a encore un contenu « {} ». */
export function readContactContent(json: Json | null | undefined): ContactContent {
  const value = (json && typeof json === "object" && !Array.isArray(json) ? json : {}) as Record<string, unknown>;
  const text = (key: string) => (typeof value[key] === "string" ? (value[key] as string) : "");
  return {
    email_subject: text("email_subject"),
    email_body: text("email_body"),
    cover_letter: text("cover_letter"),
    call_script: text("call_script"),
    missing_info: Array.isArray(value.missing_info) ? value.missing_info.filter((m): m is string => typeof m === "string") : [],
  };
}

/** Aucun texte rédigé : le message n'a encore jamais été préparé. */
export function isEmptyContent(content: ContactContent) {
  return !content.email_body.trim() && !content.cover_letter.trim() && !content.call_script.trim();
}

// Un passage à compléter : le même motif que la base (src/offers/holes.ts, migration 20261116160000) — tout crochet compte,
// « [à compléter : le téléphone] » comme « [Nom du signataire] » (messages communs compris).
const PLACEHOLDER_RE = new RegExp(PASSAGE_RE.source, PASSAGE_RE.flags);

export const PLACEHOLDER_ERROR = "Remplacez d'abord les « [à compléter] » du message.";

/** Nombre de « [à compléter] » restant dans ces textes. */
export function placeholderCount(...texts: (string | null | undefined)[]) {
  return texts.reduce((sum, text) => sum + (text?.match(PLACEHOLDER_RE)?.length ?? 0), 0);
}

export function hasPlaceholder(...texts: (string | null | undefined)[]) {
  return placeholderCount(...texts) > 0;
}

/** Textes envoyés par ce moyen : ceux qui doivent être complets avant l'envoi. */
export function sentTexts(via: SendVia, content: ContactContent) {
  if (via === "courrier") return [content.cover_letter];
  if (via === "telephone") return [content.call_script];
  return [content.email_subject, content.email_body];
}

type SignatureFields = Pick<
  Tables<"companies">,
  "signature" | "signatory_name" | "signatory_role" | "legal_name" | "name" | "phone" | "website"
>;

/** E-mail tel qu'il part : le texte du message suivi de la signature de l'entreprise qui signe. */
export function contactEmail(content: ContactContent, lead: SignatureFields) {
  return { subject: content.email_subject, text: `${content.email_body}\n\n${signatureBlock(lead)}` };
}

/** Longueur au-delà de laquelle certaines messageries tronquent ou refusent un lien mailto. */
const MAILTO_MAX = 8000;

/**
 * Lien « Ouvrir dans ma messagerie » : destinataire, objet et texte complet. Trop long, il ne garde que l'objet
 * (full = false) : le texte est alors copié à part.
 */
export function contactMailto(to: string | null, subject: string, text: string) {
  // « @ » laissé tel quel : quelques messageries ne décodent pas « %40 » dans l'adresse.
  const address = to ? encodeURIComponent(to.trim()).replace(/%40/g, "@") : "";
  const full = `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  if (full.length <= MAILTO_MAX) return { href: full, full: true };
  return { href: `mailto:${address}?subject=${encodeURIComponent(subject)}`, full: false };
}
