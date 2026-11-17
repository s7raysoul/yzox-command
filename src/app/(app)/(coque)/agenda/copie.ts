// Abonnement au calendrier (lot 7a) : ce que devient l'état de la copie du lien (module pur).

/** « toutes » ou « entreprise » : le lien est copié ; « a_la_main » : presse-papiers refusé, le lien est montré à copier. */
export type EtatCopie = "toutes" | "entreprise" | "a_la_main" | null;

/**
 * L'état après le petit délai qui suit une copie : « Lien copié » s'efface ; le champ montré pour une copie à la main reste
 * (on ne retire pas ce qu'on est en train de copier), et un délai d'une copie précédente ne l'efface pas non plus.
 */
export function apresLeDelai(etat: EtatCopie): EtatCopie {
  return etat === "toutes" || etat === "entreprise" ? null : etat;
}
