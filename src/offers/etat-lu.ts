// L'état d'une offre lu par l'éditeur (module pur, lu par le serveur comme par le navigateur).

/**
 * Ce que l'éditeur a lu à l'ouverture. Son statut et sa date d'envoi disent si l'offre est partie ou en train de partir (la
 * marque, elle, n'est jamais lue sur une offre que l'éditeur peut écrire) : tout envoi, d'ici ou d'ailleurs, change au moins
 * l'un des deux, et un ancien onglet est refusé. L'empreinte dit le texte, le destinataire et la façon de partir lus : une
 * lettre complétée par la carte, corrigée ou retouchée ailleurs depuis l'ouverture est refusée (rien n'est écrasé, lot 4). La
 * date de modification n'y entre pas : « Responsable », une relance posée ou un envoi refusé ne bloquent pas l'éditeur.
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

/**
 * Refus d'enregistrer : la lettre a changé depuis que l'éditeur l'a lue. Rien n'est enregistré ; le texte tapé reste dans la
 * page tant qu'elle n'est pas rechargée (l'éditeur propose de le copier avant).
 */
export const LETTRE_CHANGEE_EDITEUR =
  "La lettre a changé entre-temps (complétée ou corrigée ailleurs) : rien n'est enregistré. Copiez d'abord votre texte si vous voulez le garder, puis rechargez la page.";
