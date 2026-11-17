import { formatChf } from "@/offers/outcomes";
import { montantProvisoire } from "./aujourdhui";
import { appartient, type LigneChantier } from "./rail";

// Le montant qu'une ligne de Chantiers dit à droite (lot 8), module pur. En Signé : le montant gagné hors taxes de la ligne
// (signe_ht de la base : devis gagnés au montant du mur, lettres et offres gagnées sans devis gagné, une fois par entreprise),
// « CHF … HT ». Sans montant gagné noté, ou hors de Signé : le montant du devis de la ligne (provisoire tant qu'un prix manque).
// Jamais les deux additionnés : signe_ht compte déjà le devis gagné.

/**
 * Une ligne Signé dont le devis est perdu (abandonné) : signée par une lettre ou une offre, pas par ce devis. Vu au navigateur
 * (finitions du lot 8) : la carte disait « Devis n° 2026-002 · Perdu » dans Signés et ouvrait le devis perdu. Elle se montre
 * comme une lettre signée sans devis : l'objet du chantier, « Signé … », et elle ouvre le chantier.
 */
export function sansDevisPerduEnSigne<L extends Pick<LigneChantier, "etape" | "devis" | "quoteId">>(l: L): L {
  return l.etape === "signe" && l.devis?.statut === "perdu" ? { ...l, devis: null, quoteId: null } : l;
}

export function montantDeLaLigne(l: Pick<LigneChantier, "etape" | "signeHt" | "devis" | "listes">): string | null {
  if (l.etape === "signe" && l.signeHt != null) return `${formatChf(l.signeHt)} HT`;
  if (l.devis?.ht != null) return montantProvisoire(formatChf(l.devis.ht), appartient(l, "devis_a_completer"));
  return null;
}
