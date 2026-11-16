import { nextActionAfterSend, type SendVia } from "@/contacts/next-action";
import { addDays } from "@/documents/status";
import { todayZurich } from "@/lib/format";
import { isIsoDay } from "@/lib/validation";

// La relance avec une vraie date (lot 4), pour toutes les lettres et offres : la règle des anciens messages communs
// (nextActionAfterSend) : dix jours après l'envoi, trois de plus pour la poste, mais la veille de la fin de l'enquête (ou du délai
// d'offre) quand elle tombe avant ; jamais avant demain. La date est proposée avant l'envoi (l'écran la montre et la laisse
// changer) et acceptée en paramètre, bornée.

/** Une relance se pose au plus loin six mois après aujourd'hui. */
export const RELANCE_MAX_JOURS = 180;

type Fenetre = { kind: string; offer_deadline: string | null; inquiry_end: string | null };

/** Le dernier jour utile du chantier : le jour du délai d'offre (à Zurich) pour un appel d'offres, la fin de l'enquête sinon. */
export function finDeFenetre(p: Fenetre | null | undefined): string | null {
  if (!p) return null;
  if (p.kind === "appel_offres") return p.offer_deadline ? todayZurich(new Date(p.offer_deadline)) : null;
  return p.inquiry_end ?? null;
}

/** La date de relance proposée pour un envoi fait aujourd'hui (ou le jour envoyeLe) par ce moyen. */
export function relanceProposee(via: SendVia, p: Fenetre | null | undefined, aujourdhui = todayZurich(), envoyeLe = aujourdhui): string {
  return nextActionAfterSend({ via, sentDay: envoyeLe, windowEnd: finDeFenetre(p), today: aujourdhui });
}

/** Les bornes d'une date de relance choisie : de demain à six mois. */
export function bornesRelance(aujourdhui = todayZurich()) {
  return { min: addDays(aujourdhui, 1), max: addDays(aujourdhui, RELANCE_MAX_JOURS) };
}

/** Une date de relance choisie (venue du navigateur) : absente → null (la date proposée vaut) ; sinon un jour dans les bornes. */
export function relanceChoisie(valeur: unknown, aujourdhui = todayZurich()): { date: string | null } | { error: string } {
  if (valeur === undefined || valeur === null || valeur === "") return { date: null };
  const { min, max } = bornesRelance(aujourdhui);
  if (typeof valeur !== "string" || !isIsoDay(valeur) || valeur < min || valeur > max) {
    return { error: `Choisissez une date de relance entre demain et dans ${RELANCE_MAX_JOURS} jours.` };
  }
  return { date: valeur };
}
