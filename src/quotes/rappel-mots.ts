import { addDays } from "@/documents/status";
import { todayZurich } from "@/lib/format";
import { auJourOuvrable, bornesRelance } from "@/offers/relance";

// Les mots du rappel d'un devis, un mois après « Ne pas relancer » (module pur, lu par le serveur et par les écrans ; décision
// du patron du 18.11.2026 : « Me le rappeler une fois »). Une seule source pour Aujourd'hui, la page du devis et l'alerte.

/** Depuis combien de temps le devis attend, d'après le moment de l'écart : « un mois », puis « 2 mois », « 3 mois »… */
export function depuisLEcart(ecarteLe: string | null | undefined, aujourdhui: string): string {
  const t = ecarteLe ? Date.parse(ecarteLe) : Number.NaN;
  if (!Number.isFinite(t)) return "un mois";
  const jourDeLEcart = todayZurich(new Date(t));
  let mois = 0;
  // Un mois de plus à chaque tranche de trente jours écoulés depuis l'écart (le rappel paraît à trente).
  while (addDays(jourDeLEcart, 30 * (mois + 1)) <= aujourdhui) mois++;
  return mois <= 1 ? "un mois" : `${mois} mois`;
}

/** « Le devis de M. Rochat attend depuis un mois » (le nom du client comme les autres lignes de devis). */
export function devisQuiAttend(client: string, ecarteLe: string | null | undefined, aujourdhui: string): string {
  return `Le devis de ${client} attend depuis ${depuisLEcart(ecarteLe, aujourdhui)}`;
}

/** La question entière : « Le devis de M. Rochat attend depuis un mois : gagné, perdu, ou le laisser ? ». */
export function questionDuRappel(client: string, ecarteLe: string | null | undefined, aujourdhui: string): string {
  return `${devisQuiAttend(client, ecarteLe, aujourdhui)} : ${QUESTION}`;
}

/** Ce que le patron peut répondre. */
export const QUESTION = "gagné, perdu, ou le laisser ?";

/** Après « Le laisser » (avec « Annuler ») : « Le devis de M. Rochat ne vous sera plus rappelé. ». */
export function plusRappele(client: string): string {
  return `Le devis de ${client} ne vous sera plus rappelé.`;
}

/** Sur la page du devis, après « Le laisser » (sans date) : dit sobrement, avec le moyen de revenir en arrière (poser une date). */
export const LAISSE = "Vous avez choisi de ne plus être rappelé pour ce devis.";

/** Les dates proposées : dans une semaine, deux semaines, un mois (jamais un week-end), dans les bornes d'une date choisie. */
export function datesProposees(aujourdhui: string): { titre: string; jour: string }[] {
  const { min, max } = bornesRelance(aujourdhui);
  return [
    { titre: "Dans une semaine", jour: auJourOuvrable(addDays(aujourdhui, 7)) },
    { titre: "Dans deux semaines", jour: auJourOuvrable(addDays(aujourdhui, 14)) },
    { titre: "Dans un mois", jour: auJourOuvrable(addDays(aujourdhui, 30)) },
  ].filter((d) => d.jour >= min && d.jour <= max);
}
