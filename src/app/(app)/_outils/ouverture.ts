// Un panneau qui s'ouvre plusieurs fois garde l'état de son action (useActionState) d'une ouverture à l'autre : l'erreur du prix A
// s'afficherait sous le prix B. Chaque retour est marqué du numéro de l'ouverture qui l'a produit ; seul celui de l'ouverture en
// cours se montre. Module pur (lot 7b).

export type Marque<T> = T & { ouverture: number };

/** Le retour, marqué de l'ouverture qui l'a produit. */
export function marquer<T extends object>(retour: T | null | undefined, ouverture: number): Marque<T> | null {
  return retour ? { ...retour, ouverture } : null;
}

/** Le retour de cette ouverture-ci, sinon null (rien d'une ouverture précédente). */
export function retourDe<T extends object>(etat: Marque<T> | null | undefined, ouverture: number): Marque<T> | null {
  return etat && etat.ouverture === ouverture ? etat : null;
}
