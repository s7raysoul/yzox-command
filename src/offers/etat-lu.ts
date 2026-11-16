// L'état d'une offre lu par l'éditeur (module pur, lu par le serveur comme par le navigateur).

/**
 * Ce qui dit qu'une offre est partie ou en train de partir, lu à l'ouverture de l'éditeur : son statut et sa date d'envoi (la
 * marque, elle, n'est jamais lue sur une offre que l'éditeur peut écrire). Tout envoi, d'ici ou d'ailleurs, change au moins
 * l'un des deux : un ancien onglet est refusé. La date de modification n'y entre pas : « Responsable », un enregistrement suivi
 * d'un envoi refusé, une retouche faite ailleurs ne bloquent plus l'éditeur (le dernier enregistrement l'emporte).
 */
export type EtatLu = {
  statut: string;
  envoyeLe: string | null;
  /** L'empreinte du texte, du destinataire et de la façon de partir lus (src/offers/empreinte.ts) : une lettre complétée ou
   *  corrigée ailleurs depuis l'ouverture n'est pas écrasée. */
  empreinte?: string;
};

/**
 * L'état que l'éditeur renverra au prochain enregistrement : celui lu à l'ouverture de la page, figé (un rafraîchissement venu
 * d'une autre action ne le remplace jamais), puis celui que renvoie le serveur après une écriture de ce même onglet (un
 * enregistrement, ou un envoi refusé ou raté qui a laissé l'offre telle qu'il l'avait écrite). Un refus sans état ne change rien.
 */
export function suivreEtatLu(courant: EtatLu, resultat: { error?: string; message?: string; lu?: EtatLu } | null | undefined): EtatLu {
  return resultat?.lu ?? courant;
}

/** Les deux dates disent-elles le même instant (ou toutes deux aucun) ? Les écritures de la base et du navigateur diffèrent. */
export function memeInstant(a: string | null, b: string | null) {
  return a === null || b === null ? a === b : Date.parse(a) === Date.parse(b);
}
