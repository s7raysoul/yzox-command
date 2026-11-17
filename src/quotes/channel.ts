// Canal du dernier envoi d'un devis (quotes.sent_channel, module pur) : e-mail parti de l'application, lien de signature
// partagé par le patron (WhatsApp, SMS), ou devis remis en main propre (sans lien : le client ne peut pas le signer en ligne).

export type SentChannel = "email" | "lien" | "main_propre";

/** Le client a un lien pour consulter et signer : envoi par e-mail ou par un lien. Remplace les tests sur sent_message_id. */
export function hasClientLink(q: { sent_at: string | null; sent_channel: string | null }): boolean {
  return q.sent_at != null && (q.sent_channel === "email" || q.sent_channel === "lien");
}

/**
 * Lien de signature encore valable pour la version actuelle (mêmes conditions que la page du client, usableQuote, hors devis
 * accepté) : un nouveau lien le remplacerait, et celui déjà donné au client ne permettrait plus de signer.
 */
export function hasLiveLink(
  q: {
    sent_at: string | null;
    sent_channel: string | null;
    accept_token_hash: string | null;
    version: number;
    sent_version: number | null;
    outcome: string | null;
    accept_until: string | null;
  },
  today: string,
): boolean {
  return (
    hasClientLink(q) &&
    q.accept_token_hash !== null &&
    q.sent_version === q.version &&
    q.outcome !== "perdu" &&
    q.accept_until != null &&
    q.accept_until >= today
  );
}
