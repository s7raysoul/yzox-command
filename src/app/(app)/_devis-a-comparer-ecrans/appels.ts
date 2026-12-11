// « Devis à comparer » : le seul endroit d'où les écrans appellent les actions. Quand la signature d'une action bouge (la
// base retouche le geste : unité, instantané d'un poste de devis), c'est ici qu'on l'adapte, pas dans chaque écran.

export {
  adresseDuFichier,
  changerDeCible,
  chercherArchitectes,
  devisDeLArchitecte,
  devisDuChantier,
  effacerUnDevis,
  entreprisesAvecComparaison,
  etatDuRapprochement,
  etatDesLectures,
  faireUnGeste,
  lancerLaLecture,
  lireLePlafond,
  listeDesDevis,
  ouvrirLaComparaison,
  preparerLeDepot,
  postesAChoisir,
  preparerMonDevis,
  prixDesAutres,
  reglerLePlafond,
  relancerLaLecture,
  relancerLeRapprochement,
  relierAlArchitecte,
  relierAuChantier,
  retirerUneComparaison,
  verdictsDesComparaisons,
  vosDevisPour,
  type ArchitecteTrouve,
  type DevisDeLaListe,
  type DevisDuPatron,
  type EtatDuRapprochement,
  type GroupeDeLaListe,
  type LectureSuivie,
  type Plafond,
  type PosteAChoisir,
  type PrixDesAutres,
  type VerdictDeLaListe,
} from "../_devis-a-comparer/actions";

/** Le seau privé des devis déposés (le même nom que `SEAU_DEVIS_RECUS`, que les écrans ne chargent pas). */
export const SEAU = "devis-recus";

/** Les gestes tels que `faireUnGeste` les prend aujourd'hui (docs/devis-recus.md, § 12). */
export type GesteEcran =
  | { sorte: "prix"; prix: number; designation: string; prixPoses: boolean; unite?: string }
  | { sorte: "poste"; poste: { id: string; designation: string; prix: number } }
  | { sorte: "postes"; postes: { poste: { id: string; designation: string; prix: number }; quantite: number }[] }
  | { sorte: "aucun" }
  | { sorte: "confirme" }
  | { sorte: "deconfirmer" }
  | { sorte: "effacer" };
