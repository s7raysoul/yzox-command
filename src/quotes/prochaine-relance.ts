import { addDays } from "@/documents/status";
import { hasClientLink } from "./channel";
import { finDeValidite } from "./document";

// La prochaine relance d'un devis parti (module pur) : la même règle à l'envoi (send.ts, recordSent) et quand un devis
// abandonné est remis en cours (abandon.ts).

/** Jours avant la prochaine action d'un devis envoyé sans fin de validité connue. */
export const QUOTE_NEXT_ACTION_DAYS = 5;

/**
 * Prochaine action après l'envoi d'un devis : deux jours avant la fin de validité, pour relancer pendant qu'il peut encore
 * être accepté (jamais avant demain) ; sans validité connue, dans QUOTE_NEXT_ACTION_DAYS jours.
 */
export function quoteNextAction(today: string, acceptUntil: string | null) {
  if (!acceptUntil) return addDays(today, QUOTE_NEXT_ACTION_DAYS);
  const tomorrow = addDays(today, 1);
  const before = addDays(acceptUntil, -2);
  return before > tomorrow ? before : tomorrow;
}

/**
 * La même règle pour un devis déjà parti, une seule pour les trois manières d'envoyer (décision du 17.11.2026) : la fin de
 * validité de son lien (e-mail, lien à partager) ; remis en main propre, celle que le PDF remis imprime (date de la remise
 * plus la validité du devis, sinon celle de la fiche).
 */
export function prochaineRelanceDuDevis(
  today: string,
  q: { sent_at: string | null; sent_channel: string | null; accept_until: string | null; validity_days?: number | null },
  validiteDeLaFiche?: number | null,
) {
  if (hasClientLink(q)) return quoteNextAction(today, q.accept_until);
  const remise = q.sent_at && validiteDeLaFiche != null ? finDeValidite(q.sent_at, q.validity_days, validiteDeLaFiche) : null;
  return quoteNextAction(today, remise);
}
