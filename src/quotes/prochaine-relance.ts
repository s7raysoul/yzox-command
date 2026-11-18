import { addDays } from "@/documents/status";
import { auJourOuvrable, relanceDetaillee } from "@/offers/relance";
import { todayZurich } from "@/lib/format";
import { hasClientLink } from "./channel";
import { finDeValidite } from "./document";

// La prochaine relance d'un devis parti (module pur) : la même règle à l'envoi (send.ts, recordSent) et quand un devis
// abandonné est remis en cours (abandon.ts).

/** Jours avant la prochaine action d'un devis envoyé sans fin de validité connue (inchangé : cinq jours, jamais un week-end). */
export const QUOTE_NEXT_ACTION_DAYS = 5;

/**
 * La date de relance d'un devis envoyé (décision du 18.11.2026 : une seule date commande la relance, celle que la page du devis
 * montre, et la tâche du matin la respecte) : dix jours après l'envoi (FOLLOWUP_DAYS, le rythme de la relance du matin), ou
 * deux jours avant la fin de validité si c'est plus tôt, pour relancer pendant qu'il peut encore être accepté. Jamais un
 * week-end (la règle des lettres, relanceDetaillee : reculée au vendredi quand la fin de validité la borne, avancée au lundi
 * sinon), jamais avant demain. Sans validité connue : dans QUOTE_NEXT_ACTION_DAYS jours. envoyeLe : le jour de l'envoi (un
 * devis remis en cours après un abandon : son envoi d'origine).
 */
export function quoteNextAction(today: string, acceptUntil: string | null, envoyeLe: string = today) {
  const tomorrow = addDays(today, 1);
  if (!acceptUntil) return auJourOuvrable(addDays(today, QUOTE_NEXT_ACTION_DAYS));
  // Validité qui finit avant deux jours (ou passée) : demain, comme avant.
  if (addDays(acceptUntil, -2) <= tomorrow) return tomorrow;
  // La règle des lettres, la veille de la fin de validité tenant lieu de fin d'enquête : la relance tombe au plus tard la veille
  // de cette veille, c'est-à-dire deux jours avant la fin de validité.
  return relanceDetaillee("app", { kind: "enquete", offer_deadline: null, inquiry_end: addDays(acceptUntil, -1) }, today, envoyeLe).date;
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
  // Le jour de l'envoi d'origine : un devis remis en cours garde le rythme de son envoi (jamais avant demain).
  const envoi = q.sent_at ? Date.parse(q.sent_at) : Number.NaN;
  const envoyeLe = Number.isFinite(envoi) ? todayZurich(new Date(envoi)) : today;
  if (hasClientLink(q)) return quoteNextAction(today, q.accept_until, envoyeLe);
  const remise = q.sent_at && validiteDeLaFiche != null ? finDeValidite(q.sent_at, q.validity_days, validiteDeLaFiche) : null;
  return quoteNextAction(today, remise, envoyeLe);
}
