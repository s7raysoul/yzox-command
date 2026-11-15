// Marque d'un envoi d'offre en suspens et ses mots à l'écran (module pur, lu par le serveur comme par le navigateur).

/**
 * Marque posée sur une offre réservée pour l'envoi (« envoyée », datée) tant que l'e-mail n'est pas confirmé parti ;
 * l'enregistrement de l'envoi l'efface. Une offre qui la garde (fonction coupée pendant l'échange avec le serveur d'envoi) est
 * dite « Envoi non confirmé » partout, ne compte pas comme contactée et n'est pas relancée.
 */
export const ENVOI_EN_COURS = "Envoi en cours";

/** L'offre a été réservée pour l'envoi, mais l'envoi n'a jamais été confirmé. */
export function envoiNonConfirme(d: { status: string; send_error: string | null }) {
  return d.status === "envoye" && d.send_error === ENVOI_EN_COURS;
}

/** Le mot de l'écran pour une offre dans cet état. */
export const TEXTE_NON_CONFIRME = "Envoi non confirmé : vérifiez la copie dans votre boîte";

/** Les envois qui peuvent être relancés : sans ceux dont l'envoi n'a jamais été confirmé (aucune relance d'un e-mail douteux). */
export function sansEnvoiEnSuspens<T extends { send_error: string | null }>(envois: T[]) {
  return envois.filter((d) => d.send_error !== ENVOI_EN_COURS);
}
