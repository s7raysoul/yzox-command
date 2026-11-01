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
  /** Poste proposé en option : hors du total du devis, le client le choisit en acceptant en ligne. Toujours chiffré. */
  option?: boolean;
};

/** Au plus 30 options par devis : au-delà, la page du client devient un catalogue. */
export const MAX_QUOTE_OPTIONS = 30;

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

/**
 * Totaux du devis : hors taxes (postes chiffrés seulement), TVA 8.1 % arrondie aux 5 centimes, TTC. Les options n'y entrent
 * que si le client les a choisies (`chosen` : rangs des postes dans le devis) ; sans choix, c'est le total du devis de base.
 */
export function quoteTotals(positions: Pick<QuotePosition, "total" | "unit_price" | "option">[], chosen: ReadonlySet<number> = new Set()) {
  const counted = positions.filter((p, i) => !p.option || chosen.has(i));
  const net = round2(counted.reduce((sum, p) => sum + (p.total ?? 0), 0));
  const vat = round05(net * VAT_RATE);
  return { net, vat, gross: round2(net + vat), missing: counted.filter((p) => p.unit_price === null).length };
}

/** Options du devis avec leur rang (celui que le client renvoie en les choisissant). */
export function quoteOptions<T extends Pick<QuotePosition, "option">>(positions: T[]) {
  return positions.flatMap((p, index) => (p.option ? [{ ...p, index }] : []));
}

/** Somme hors TVA des options proposées. */
export function optionsNet(positions: Pick<QuotePosition, "total" | "option">[]) {
  return round2(positions.reduce((sum, p) => sum + (p.option ? (p.total ?? 0) : 0), 0));
}

/**
 * Options cochées par le client, relues depuis la page publique : seulement des rangs entiers qui désignent une option du
 * devis, sans doublon ; null si la liste est illisible (le choix n'est pas deviné).
 */
export function parseChosenOptions(value: unknown, positions: Pick<QuotePosition, "option">[]): Set<number> | null {
  if (value === undefined || value === null || value === "") return new Set();
  let list: unknown = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list) || list.length > MAX_QUOTE_OPTIONS) return null;
  const chosen = new Set<number>();
  for (const index of list) {
    if (typeof index !== "number" || !Number.isInteger(index) || !positions[index]?.option || chosen.has(index)) return null;
    chosen.add(index);
  }
  return chosen;
}
