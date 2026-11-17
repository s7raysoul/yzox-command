import { ajouterJours, jourDelaiOffre } from "@/chantiers/aujourdhui";
import type { LigneChantier } from "@/chantiers/rail";

// Les dates de « Plus tard » (module pur) : quand un chantier revient dans « À trier ». Jamais après son échéance (le délai
// d'offre d'un appel d'offres, la fin d'enquête d'une mise à l'enquête : passée, plus rien à décider), jamais avant demain,
// jamais au-delà de six mois. Aucune date possible et pas de permis vaudois : pas de « Plus tard » (le tour dit « Passer »).

/** Un chantier vaudois mis à l'enquête : « Quand le permis est délivré » est possible (decide_liasse et snoozeProject). */
export function permisVaud(l: Pick<LigneChantier, "canton" | "sorte">) {
  return l.canton === "VD" && l.sorte === "enquete";
}

/** Le dernier jour où le chantier se décide encore : le jour du délai d'offre, ou le jour de fin d'enquête ; null sans date. */
export function jourDEcheance(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "finEnquete">): string | null {
  if (l.sorte === "appel_offres") return jourDelaiOffre(l);
  if (l.sorte === "enquete") return l.finEnquete ?? null;
  return null;
}

/**
 * Les dates de « Plus tard » d'une ligne : dans une semaine, à la fin de l'enquête (si elle tombe dans les six mois), sinon
 * dans un mois (hors Vaud) ; jamais après l'échéance du chantier, jamais avant demain.
 */
export function datesPlusTard(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "finEnquete" | "canton">, jour: string): { titre: string; until: string }[] {
  const demain = ajouterJours(jour, 1);
  const dans180 = ajouterJours(jour, 180);
  const echeance = jourDEcheance(l);
  const avantEcheance = (until: string) => !echeance || until <= echeance;
  const permis = permisVaud(l);
  const finEnquete = l.sorte === "enquete" && l.finEnquete && l.finEnquete >= demain && l.finEnquete <= dans180 ? l.finEnquete : null;
  return [
    { titre: "Dans une semaine", until: ajouterJours(jour, 7) },
    ...(finEnquete ? [{ titre: "À la fin de l'enquête", until: finEnquete }] : []),
    ...(!finEnquete && !permis ? [{ titre: "Dans un mois", until: ajouterJours(jour, 30) }] : []),
  ].filter((d) => avantEcheance(d.until) && d.until >= demain);
}

/** « Plus tard » est-il possible : une date avant l'échéance, ou le permis à Vaud. */
export function plusTardPossiblePour(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "finEnquete" | "canton">, jour: string): boolean {
  return datesPlusTard(l, jour).length > 0 || permisVaud(l);
}
