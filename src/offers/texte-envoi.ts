// Marque d'un envoi d'offre en suspens et ses mots à l'écran (module pur, lu par le serveur comme par le navigateur).

/**
 * Marque posée sur une offre réservée pour l'envoi (« envoyée », datée de la réservation) tant que l'e-mail n'est pas
 * confirmé parti ; l'enregistrement de l'envoi l'efface. Une offre qui la garde ne compte pas comme contactée et n'est pas
 * relancée. Les cinq premières minutes, c'est un envoi en cours (« Envoi en cours… », aucun geste) ; ensuite, un envoi qui
 * n'a jamais été confirmé (fonction coupée pendant l'échange avec le serveur d'envoi) : « Envoi non confirmé », avec
 * « Oui, il est parti » et « Renvoyer », que le serveur n'accepte qu'à partir de là.
 */
export const ENVOI_EN_COURS = "Envoi en cours";

/**
 * Âge d'une réservation à partir duquel l'envoi est dit « non confirmé » (et ses gestes acceptés). La règle repose sur la
 * limite de durée des fonctions synchrones en ligne (Netlify, une minute au plus) : passé ce temps, la fonction qui envoyait
 * ne tourne plus, l'e-mail est parti ou non, mais plus rien ne viendra le confirmer. Elle serait fausse si l'envoi passait un
 * jour dans une tâche de fond (jusqu'à quinze minutes) : il faudrait alors revoir ce délai.
 */
export const DELAI_CONFIRMATION_MS = 5 * 60_000;

type Suivi = { status: string; send_error: string | null; sent_at: string | null };

/** « en_cours » : réservée il y a moins de cinq minutes ; « non_confirme » : plus vieille ; null : rien en suspens. */
export function etatEnvoi(d: Suivi, maintenant = Date.now()): "en_cours" | "non_confirme" | null {
  if (d.status !== "envoye" || d.send_error !== ENVOI_EN_COURS) return null;
  const reserve = d.sent_at ? Date.parse(d.sent_at) : Number.NaN;
  return Number.isFinite(reserve) && maintenant - reserve < DELAI_CONFIRMATION_MS ? "en_cours" : "non_confirme";
}

/** L'offre porte la marque (en cours ou non confirmée) : elle n'est ni « partie » ni contactée. */
export function envoiEnSuspens(d: Suivi) {
  return etatEnvoi(d) !== null;
}

/** L'offre a été réservée il y a plus de cinq minutes, et l'envoi n'a jamais été confirmé. */
export function envoiNonConfirme(d: Suivi, maintenant = Date.now()) {
  return etatEnvoi(d, maintenant) === "non_confirme";
}

/** Le mot de l'écran pour une offre dont l'envoi n'a jamais été confirmé. */
export const TEXTE_NON_CONFIRME = "Envoi non confirmé : vérifiez la copie dans votre boîte";

/** Le mot de l'écran pendant un envoi (les cinq premières minutes). */
export const TEXTE_EN_COURS = "Envoi en cours…";

/** Le mot de l'écran selon l'état de l'envoi ; null s'il n'y a rien en suspens. */
export function texteEnvoi(etat: "en_cours" | "non_confirme" | null) {
  return etat === "en_cours" ? TEXTE_EN_COURS : etat === "non_confirme" ? TEXTE_NON_CONFIRME : null;
}

/** La confirmation de « Renvoyer », qui dit la vérité. */
export function texteRenvoi(destinataire: string | null) {
  return `Si le premier e-mail est en fait parti, ${destinataire ?? "le destinataire"} le recevra deux fois.`;
}

/** Les envois qui peuvent être relancés : sans ceux dont l'envoi n'a jamais été confirmé (aucune relance d'un e-mail douteux). */
export function sansEnvoiEnSuspens<T extends { send_error: string | null }>(envois: T[]) {
  return envois.filter((d) => d.send_error !== ENVOI_EN_COURS);
}
