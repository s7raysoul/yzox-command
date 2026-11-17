import { formatChf } from "@/offers/outcomes";
import { montantProvisoire } from "./aujourdhui";
import { appartient, type LigneChantier } from "./rail";

// Le montant qu'une ligne de Chantiers dit à droite (lot 8), module pur. En Signé : le montant gagné hors taxes de la ligne
// (signe_ht de la base : devis gagnés au montant du mur, lettres et offres gagnées sans devis gagné, une fois par entreprise),
// « CHF … HT ». Sans montant gagné noté, ou hors de Signé : le montant du devis de la ligne (provisoire tant qu'un prix manque).
// Jamais les deux additionnés : signe_ht compte déjà le devis gagné.

export function montantDeLaLigne(l: Pick<LigneChantier, "etape" | "signeHt" | "devis" | "listes">): string | null {
  if (l.etape === "signe" && l.signeHt != null) return `${formatChf(l.signeHt)} HT`;
  if (l.devis?.ht != null) return montantProvisoire(formatChf(l.devis.ht), appartient(l, "devis_a_completer"));
  return null;
}
