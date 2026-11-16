import { clePoste } from "@/estimates/saisie";
import type { EstimatePosition } from "@/estimates/positions";

// L'écran « L'offre » (lot 4), module pur : le bordereau tel que l'aide au chiffrage l'a rapproché (estimates.positions), dit
// pour l'écran ; et ce qui reste à faire, avec les colonnes de lettres_et_offres (les mêmes nombres que l'accueil).

/** Position allégée envoyée au navigateur (comme l'ancienne fiche : textes raccourcis). */
export type PosteVu = {
  index: number;
  /** La clé stable du poste (feuille et ligne), celle des champs « price_<clé> » de updateEstimatePrices. */
  cle: string;
  row: number;
  position: string | null;
  designation: string;
  quantity: number;
  unit: string | null;
  itemLabel: string | null;
  unitPrice: number | null;
  total: number | null;
  confidence: "haute" | "moyenne" | "faible" | null;
  edited: boolean;
};

const coupe = (t: string | null, max: number) => (t && t.length > max ? `${t.slice(0, max - 1)}…` : t);

export function postesVus(positions: readonly EstimatePosition[]): PosteVu[] {
  return positions.map((p, index) => ({
    index,
    cle: clePoste(p),
    row: p.row,
    position: coupe(p.position, 20),
    designation: coupe(p.designation, 300) ?? "",
    quantity: p.quantity,
    unit: p.unit,
    itemLabel: coupe(p.item_label, 120),
    unitPrice: p.unit_price,
    total: p.total,
    confidence: p.confidence,
    edited: p.edited === true,
  }));
}

/** Le bordereau en quatre nombres : postes, avec un prix, sans prix, à vérifier (lecture peu sûre), et le total des postes chiffrés. */
export function resumeBordereau(postes: readonly PosteVu[], total: number | null) {
  const avecPrix = postes.filter((p) => p.unitPrice !== null).length;
  return {
    postes: postes.length,
    avecPrix,
    // Les postes rapprochés d'un article de votre bibliothèque (les autres prix sont saisis à la main) (N22).
    bibliotheque: postes.filter((p) => p.itemLabel !== null).length,
    sansPrix: postes.length - avecPrix,
    aVerifier: postes.filter((p) => p.unitPrice !== null && p.confidence === "faible" && !p.edited).length,
    total: total ?? 0,
  };
}

/** « 5 prix et 2 pièces » ; « rien » s'il ne reste rien (colonnes prix_sans_valeur et pieces_manquantes de la lecture). */
export function texteReste(prix: number, pieces: number, passages = 0): string | null {
  const parts = [
    prix > 0 ? `${prix} prix` : null,
    pieces > 0 ? `${pieces} ${pieces > 1 ? "pièces" : "pièce"}` : null,
    // Les passages de la lettre d'accompagnement (G9) : « 2 prix, 4 pièces et 1 passage dans la lettre ».
    passages > 0 ? `${passages} ${passages > 1 ? "passages" : "passage"} dans la lettre` : null,
  ].filter((p): p is string => Boolean(p));
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`;
}

/**
 * L'état d'une attestation lu dans attestations_de : prete, a_renouveler, manque ; « prete_sans_date » (migration
 * 20261116150000) : déposée sans date de validité, prête, mais la date est à vérifier. Une valeur inconnue : à vérifier
 * (jamais « manque » pour un document déposé).
 */
export function etatAttestation(etat: string): "prete" | "a_renouveler" | "manque" | "a_verifier" {
  if (etat === "prete" || etat === "a_renouveler" || etat === "manque") return etat;
  return "a_verifier";
}

/** Les états du bordereau que la carte explique (lettres_et_offres, migration 20261116170000), avec le geste à faire. */
export function gesteBordereau(etat: string | null | undefined, chiffre = false): string | null {
  switch (etat) {
    case "a_choisir":
      return "Choisissez la série à chiffrer : le choix se fera ici, bientôt.";
    case "non_remplissable":
      return chiffre
        ? "Chiffrez avec la feuille de travail, puis reportez les prix dans le bordereau vous-même."
        : "Si vous l'avez en Excel, déposez-la ci-dessous ; sinon, les prix se reportent à la main dans le bordereau.";
    case "aucun_fichier":
      return "Déposez la série de prix ci-dessous (Excel ou CSV).";
    case "a_relancer":
      return "Déposez de nouveau la série de prix ci-dessous : le chiffrage se refait.";
    default:
      return null;
  }
}

export const FACONS_DEPOT = [
  { code: "simap", texte: "Sur simap.ch" },
  { code: "poste", texte: "Par la poste" },
  { code: "email", texte: "Par e-mail" },
  { code: "en_main", texte: "En main propre" },
] as const;

/** « déposée sur simap.ch », « remise en main propre ». */
export function texteFacon(par: string | null): string {
  switch (par) {
    case "simap":
      return "sur simap.ch";
    case "poste":
      return "par la poste";
    case "email":
      return "par e-mail";
    case "en_main":
      return "en main propre";
    default:
      return "";
  }
}
