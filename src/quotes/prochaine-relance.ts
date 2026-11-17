import { addDays } from "@/documents/status";
import { hasClientLink } from "./channel";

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
 * La même règle pour un devis déjà parti : sa fin de validité compte seulement s'il est parti avec un lien (e-mail ou lien
 * à partager), comme à l'envoi ; remis en main propre, il n'en a pas.
 */
export function prochaineRelanceDuDevis(today: string, q: { sent_at: string | null; sent_channel: string | null; accept_until: string | null }) {
  return quoteNextAction(today, hasClientLink(q) ? q.accept_until : null);
}
