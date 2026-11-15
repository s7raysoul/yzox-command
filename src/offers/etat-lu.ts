// L'état d'une offre lu par l'éditeur (module pur, lu par le serveur comme par le navigateur).

/** Le statut et la date de modification que l'éditeur renvoie à chaque enregistrement (la garde de src/offers/brouillon.ts). */
export type EtatLu = { statut: string; modifieLe: string };

/**
 * L'état que l'éditeur renverra au prochain enregistrement : celui lu à l'ouverture de la page, figé (un rafraîchissement venu
 * d'une autre action, « Attribué à » par exemple, ne le remplace jamais), puis celui que renvoie un enregistrement réussi de
 * ce même onglet (deux enregistrements de suite passent). Un refus ne change rien.
 */
export function suivreEtatLu(courant: EtatLu, resultat: { error?: string; message?: string; lu?: EtatLu } | null | undefined): EtatLu {
  return resultat && !resultat.error && resultat.lu ? resultat.lu : courant;
}
