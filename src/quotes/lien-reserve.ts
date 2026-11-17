import { ACCEPT_LINK_MARKER } from "./email";

// Le lien personnel du client ne reste pas en clair dans la réservation d'un e-mail (quote_send_reservations, formes-base.md
// o) : le message y est gardé avec le repère à la place du lien, et le lien (refait depuis le jeton chiffré) est remis au
// moment de renvoyer. L'e-mail qui part, lui, ne change pas.

/** Le message à garder : chaque lien du client remplacé par le repère. */
export function sansLeLien(message: string, lien: string | null | undefined) {
  if (!lien) return message;
  return message.replaceAll(lien, ACCEPT_LINK_MARKER).replaceAll(lien.replaceAll("&", "&amp;"), ACCEPT_LINK_MARKER);
}

/** Le message à renvoyer : le repère remplacé par le lien du client. */
export function avecLeLien(message: string, lien: string) {
  return message.replaceAll(ACCEPT_LINK_MARKER, lien);
}

/** Le message garde-t-il un repère que rien n'a remplacé (lien impossible à refaire) ? Un tel message ne part jamais. */
export function lienManquant(...messages: string[]) {
  return messages.some((m) => m.includes(ACCEPT_LINK_MARKER));
}

export const LIEN_A_REFAIRE =
  "Le lien du client n'a pas pu être remis dans le message : répondez « Non, il n'est pas parti », puis envoyez le devis à nouveau. Rien n'est reparti.";
