import { shortDate } from "@/lib/format";
import { isSignedOnline } from "./amounts";

// Canal du dernier envoi d'un devis (quotes.sent_channel, module pur) : e-mail parti de l'application, lien de signature
// partagé par le patron (WhatsApp, SMS), ou devis remis en main propre (sans lien : le client ne peut pas le signer en ligne).

export type SentChannel = "email" | "lien" | "main_propre";

/** Le client a un lien pour consulter et signer : envoi par e-mail ou par un lien. Remplace les tests sur sent_message_id. */
export function hasClientLink(q: { sent_at: string | null; sent_channel: string | null }): boolean {
  return q.sent_at != null && (q.sent_channel === "email" || q.sent_channel === "lien");
}

/** « Envoyé le 31 oct. », « Lien de signature partagé le 2 nov. », « Remis en main propre le 31 oct. » (mêmes mots que la fiche du devis). */
export function sentLabel(q: { sent_at: string | null; sent_channel: string | null }, today: string): string | null {
  if (!q.sent_at) return null;
  const day = shortDate(q.sent_at, today);
  if (q.sent_channel === "lien") return `Lien de signature partagé le ${day}`;
  if (q.sent_channel === "main_propre") return `Remis en main propre le ${day}`;
  return `Envoyé le ${day}`;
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

/**
 * Miroir de day_stakes.to_sign (testé contre la fonction SQL) : signable maintenant, comme la page du client (usableQuote) et
 * accept_quote_signed le permettent. Version envoyée non modifiée depuis, fin de validité connue et à venir, pas signé en
 * ligne (une signature d'une version précédente ne compte pas : devis rouvert puis renvoyé). Le jeton n'est vérifié que
 * s'il est passé (null : pas de lien) ; une page qui ne lit pas son empreinte (navigateur) l'omet.
 */
export function isToSign(
  q: {
    sent_at: string | null;
    sent_channel: string | null;
    accept_token_hash?: string | null;
    version: number;
    sent_version: number | null;
    outcome: string | null;
    accepted_at: string | null;
    accepted_version: number | null;
    accept_until: string | null;
  },
  today: string,
): boolean {
  return (
    hasClientLink(q) &&
    q.accept_token_hash !== null &&
    q.sent_version === q.version &&
    q.outcome === "devis" &&
    !isSignedOnline(q) &&
    q.accept_until != null &&
    q.accept_until >= today
  );
}
