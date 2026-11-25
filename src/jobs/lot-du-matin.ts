import { startJob } from "./run";
import { TACHE_EN_FILE_PERDUE_MS, idDeLaTacheDuJour, lancerLaTacheDuJour, tacheARelancer, type DependancesDuJour, type TacheLue } from "./tache-du-jour";

// Une seule tâche du matin par jour (lot « collecte-qui-deborde », après le 23.11.2026 : la fonction planifiée a été déclenchée
// deux fois par l'hébergeur, à 9 secondes d'écart, d'où deux lots, deux contrôles des notes et deux alertes).
//
// Le lot du matin reçoit un identifiant tiré du jour à Zurich (le même pour toute la journée) : la base refuse un second lot
// avec le même identifiant (clé primaire de jobs), même si les deux déclenchements arrivent ensemble. Rien à migrer, et rien
// d'autre ne change : « Lancer la collecte » (collecte à la demande, sans payload.matin) garde un identifiant au hasard et part à
// toute heure, autant de fois que voulu. La règle est partagée avec les autres tâches planifiées (src/jobs/tache-du-jour.ts).
//
// Un lot créé mais jamais lancé (la fonction d'arrière-plan a refusé l'appel : « Déclenchement impossible (HTTP …) » ; ou
// l'appel s'est perdu sur le réseau : resté en file) ne bloque pas la journée : un second déclenchement le relance.

/** Le nom d'origine du lot : son identifiant d'un jour ne change pas (idDeLaTacheDuJour). */
const NOM_DU_LOT = "collecte-du-matin";

/** L'identifiant du lot du matin d'un jour (AAAA-MM-JJ, à Zurich) : un UUID de version 8 tiré de la date. */
export function idDuLotDuMatin(jour: string): string {
  return idDeLaTacheDuJour(NOM_DU_LOT, jour);
}

/** Voir TACHE_EN_FILE_PERDUE_MS. */
export const LOT_EN_FILE_PERDU_MS = TACHE_EN_FILE_PERDUE_MS;

export type LotLu = TacheLue;

/** Le lot existant est-il à relancer (module pur) ? Voir tacheARelancer. */
export const lotARelancer = tacheARelancer;

/**
 * Lance le lot du matin (fonction planifiée de 5 h UTC), une fois par jour : un second déclenchement le même jour ne crée rien
 * et le dit dans le journal, sauf si le lot existant n'a jamais été lancé : il est alors relancé, une seule fois par
 * déclenchement. Rend l'identifiant du lot créé ou relancé, ou null s'il existait déjà et n'est pas à relancer.
 */
export function lancerLeLotDuMatin(maintenant = new Date(), lancer: typeof startJob = startJob, deps: DependancesDuJour = {}): Promise<string | null> {
  return lancerLaTacheDuJour({ nom: NOM_DU_LOT, type: "daily", payload: { matin: true }, libelle: "Collecte du matin" }, maintenant, lancer, deps);
}
