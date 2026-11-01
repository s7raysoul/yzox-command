import { round2 } from "@/estimates/numbers";
import type { Confidence } from "@/estimates/positions";

// Postes d'un devis sur plans et totaux (module sans dépendance serveur : utilisable aussi côté navigateur).

export const VAT_RATE = 0.081;
export const MAX_QUOTE_POSITIONS = 300;

/** Poste d'un devis, tel qu'enregistré dans quotes.positions. */
export type QuotePosition = {
  cfc: string | null;
  designation: string;
  quantity: number;
  unit: string | null;
  matched_item_id: string | null;
  /** Désignation de l'article de la bibliothèque au moment de la lecture des plans. */
  item_label: string | null;
  /** Toujours repris de la bibliothèque de prix (ou saisi à la main) ; null = prix manquant. */
  unit_price: number | null;
  total: number | null;
  confidence: Confidence | null;
  /** D'où vient la quantité : plan et calcul. */
  source: string | null;
  note: string | null;
  /** Poste corrigé ou ajouté à la main. */
  edited?: boolean;
};

/** Total de la ligne : quantité × prix unitaire, arrondi au centime ; vide sans prix. Seule règle d'arrondi des lignes. */
export function quoteLineTotal(quantity: number, unitPrice: number | null) {
  return unitPrice === null ? null : round2(quantity * unitPrice);
}

/**
 * Postes enregistrés (quotes.positions), chaque total recalculé par quoteLineTotal : la page, le PDF, l'Excel et la page du
 * client affichent les mêmes montants, même pour un poste enregistré avec un autre arrondi (1283.34 pour 25.9 × 49.55).
 */
export function readPositions(value: unknown): QuotePosition[] {
  const positions = (Array.isArray(value) ? value : []) as QuotePosition[];
  return positions.map((p) => ({ ...p, total: quoteLineTotal(p.quantity, p.unit_price) }));
}

/** Arrondi aux 5 centimes, comme sur les factures suisses. */
export function round05(value: number) {
  return Math.round(Number((value * 20).toPrecision(15))) / 20;
}

/** Totaux du devis : hors taxes (postes chiffrés seulement), TVA 8.1 % arrondie aux 5 centimes, TTC. */
export function quoteTotals(positions: Pick<QuotePosition, "total" | "unit_price">[]) {
  const net = round2(positions.reduce((sum, p) => sum + (p.total ?? 0), 0));
  const vat = round05(net * VAT_RATE);
  return { net, vat, gross: round2(net + vat), missing: positions.filter((p) => p.unit_price === null).length };
}
