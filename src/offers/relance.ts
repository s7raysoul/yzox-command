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

/** Le jour de la semaine d'un jour AAAA-MM-JJ (0 dimanche … 6 samedi) : un jour du calendrier, le même partout. */
export function jourDeLaSemaine(jour: string): number {
  return new Date(`${jour}T12:00:00Z`).getUTCDay();
}

const weekEnd = (jour: string) => {
  const j = jourDeLaSemaine(jour);
  return j === 0 || j === 6;
};

/** Un jour proposé qui tombe un samedi ou un dimanche avance au lundi. */
export function auJourOuvrable(jour: string): string {
  const j = jourDeLaSemaine(jour);
  return j === 6 ? addDays(jour, 2) : j === 0 ? addDays(jour, 1) : jour;
}

/** La date de relance proposée, et la fin de l'enquête (ou du délai d'offre) quand c'est elle qui la décide (« l'enquête se
 *  termine le … » à l'écran) ; finLe null sinon. */
export type RelanceDetaillee = { date: string; finLe: string | null };

/**
 * La date de relance proposée pour un envoi fait aujourd'hui (à Zurich) ou le jour envoyeLe, par ce moyen. Jamais un samedi
 * ni un dimanche : elle recule au vendredi d'avant quand c'est la fin de l'enquête (ou du délai d'offre) qui la borne, elle
 * avance au lundi sinon ; toujours à partir de demain (demain un samedi : lundi). Mais quand la fin n'est pas passée et qu'il
 * ne reste aucun jour ouvrable entre demain et sa veille, demain est proposé, même un samedi (un lundi d'après serait trop
 * tard). Les jours fériés ne sont pas pris en compte. Une date choisie à la main reste libre.
 */
export function relanceDetaillee(via: SendVia, p: Fenetre | null | undefined, aujourdhui = todayZurich(), envoyeLe = aujourdhui): RelanceDetaillee {
  const fin = finDeFenetre(p);
  const demain = addDays(aujourdhui, 1);
  if (fin !== null && fin >= demain) {
    const veille = addDays(fin, -1);
    let ouvrable = false;
    for (let j = demain; j <= veille; j = addDays(j, 1)) if (!weekEnd(j)) ouvrable = true;
    if (!ouvrable) return { date: demain, finLe: fin };
  }
  let jour = nextActionAfterSend({ via, sentDay: envoyeLe, windowEnd: fin, today: aujourdhui });
  let borneeParLaFin = fin !== null && jour === addDays(fin, -1);
  const vendrediDAvant = (j: string) => addDays(j, jourDeLaSemaine(j) === 6 ? -1 : -2);
  if (weekEnd(jour)) {
    const lundi = auJourOuvrable(jour);
    // Le lundi atteindrait la veille de la fin, ou la fin : on recule au vendredi d'avant (la fin borne la date).
    if (borneeParLaFin || (fin !== null && fin >= demain && lundi >= addDays(fin, -1))) {
      jour = vendrediDAvant(jour);
      borneeParLaFin = fin !== null;
    } else jour = lundi;
  }
  if (jour < demain) jour = demain;
  jour = auJourOuvrable(jour);
  return { date: jour, finLe: borneeParLaFin && fin !== null && jour < fin ? fin : null };
}

/** La date de relance proposée (relanceDetaillee). */
export function relanceProposee(via: SendVia, p: Fenetre | null | undefined, aujourdhui = todayZurich(), envoyeLe = aujourdhui): string {
  return relanceDetaillee(via, p, aujourdhui, envoyeLe).date;
}

/** Une date déjà prévue qui vaut encore : à partir de demain ; passée (ou aujourd'hui), elle ne compte plus. */
export function dateEncorePrevue(prevue: string | null | undefined, aujourdhui = todayZurich()): string | null {
  return prevue && prevue >= addDays(aujourdhui, 1) ? prevue : null;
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
