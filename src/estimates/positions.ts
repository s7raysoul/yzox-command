import { parseSwissNumber, round2 } from "./numbers";
import { DESIGNATION, UNIT, findHeader, type ColumnSpec, type Table } from "./sheet";

export const MAX_POSITIONS = 1500;
const MAX_DESIGNATION = 1000;
const MAX_CONTEXT = 200;

export type Confidence = "haute" | "moyenne" | "faible";

/** Position d'une série de prix, telle qu'enregistrée dans estimates.positions. */
export type EstimatePosition = {
  /** Ligne du fichier d'origine. */
  row: number;
  position: string | null;
  designation: string;
  /** Titres de chapitre qui précèdent la position. */
  context: string | null;
  quantity: number;
  unit: string | null;
  matched_item_id: string | null;
  /** Désignation de l'article de la bibliothèque au moment du rapprochement. */
  item_label: string | null;
  unit_price: number | null;
  total: number | null;
  confidence: Confidence | null;
  note: string | null;
  /** Prix modifié à la main après le rapprochement. */
  edited?: boolean;
};

// Série de prix : n° de position, désignation, quantité, unité.
const POSITION_COLUMNS: ColumnSpec[] = [
  { key: "position", label: "Position", pattern: /^(position|pos|n|no|nr|num|numero|art|article)\b/ },
  { key: "designation", label: "Désignation", pattern: DESIGNATION, required: true },
  { key: "quantity", label: "Quantité", pattern: /^(quantite|quantites|qte|qtes|qt|quant|quantity|menge|nombre)\b/, required: true },
  { key: "unit", label: "Unité", pattern: UNIT },
];

// Lignes de récapitulation : ni position ni titre de chapitre.
const SUMMARY_ROW = /^(sous[\s-]?total|total|report|a reporter|à reporter|montant|récapitulation|recapitulation)\b/i;
// Forfait écrit en toutes lettres dans la colonne des quantités : une unité.
const LUMP_SUM = /^(fft|ft|forfait|gl|global|ens|ensemble)\.?$/i;
const QUANTITY_WITH_UNIT = /^([\d'’\s.,]*\d)\s*([a-zA-Zµ²³][\w²³'’ .]{0,9})$/;

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Positions d'une série de prix. Une ligne avec une désignation mais sans quantité est un titre de chapitre :
 * elle sert de contexte aux positions suivantes. Quantité nulle, négative ou illisible : ligne ignorée.
 */
export function parsePositions(rows: Table) {
  const header = findHeader(rows, POSITION_COLUMNS);
  if ("error" in header) throw new Error(header.error);
  const { columns } = header;
  const cell = (row: string[], key: string) => (columns[key] === undefined ? "" : (row[columns[key]] ?? "").trim());

  const positions: EstimatePosition[] = [];
  let context: string[] = [];
  let lastWasPosition = false;
  let skipped = 0;
  let truncated = false;

  for (let r = header.row + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const designation = cell(row, "designation").replace(/\s+/g, " ");
    const quantityText = cell(row, "quantity");
    const position = cell(row, "position");
    if (!designation) {
      if (quantityText) skipped++;
      continue;
    }
    if (SUMMARY_ROW.test(designation)) continue;

    if (!quantityText) {
      // Titre de chapitre (ou début d'un texte de position sur plusieurs lignes).
      if (lastWasPosition) context = [];
      context = [...context, clip(position ? `${position} ${designation}` : designation, MAX_CONTEXT)].slice(-3);
      lastWasPosition = false;
      continue;
    }

    let unit = cell(row, "unit") || null;
    let quantity = parseSwissNumber(quantityText);
    const withUnit = QUANTITY_WITH_UNIT.exec(quantityText);
    if (LUMP_SUM.test(quantityText)) {
      quantity = 1;
      unit = unit ?? "fft";
    } else if (Number.isNaN(quantity) && withUnit) {
      // « 45 m2 » dans la colonne des quantités.
      quantity = parseSwissNumber(withUnit[1]);
      unit = unit ?? withUnit[2].trim();
    }
    if (quantity === null || Number.isNaN(quantity) || quantity <= 0) {
      skipped++;
      continue;
    }
    if (positions.length >= MAX_POSITIONS) {
      truncated = true;
      break;
    }
    positions.push({
      row: r + 1,
      position: position || null,
      designation: clip(designation, MAX_DESIGNATION),
      context: context.length > 0 ? clip(context.join(" › "), MAX_CONTEXT * 2) : null,
      quantity,
      unit: unit ? clip(unit, 20) : null,
      matched_item_id: null,
      item_label: null,
      unit_price: null,
      total: null,
      confidence: null,
      note: null,
    });
    lastWasPosition = true;
  }
  return { positions, skipped, truncated };
}

/** Total de la ligne : quantité × prix unitaire, arrondi au centime ; vide sans prix. */
export function lineTotal(quantity: number, unitPrice: number | null) {
  return unitPrice === null ? null : round2(quantity * unitPrice);
}

/** Somme des lignes chiffrées (les lignes sans prix ne comptent pas). */
export function estimateTotal(positions: Pick<EstimatePosition, "total">[]) {
  return round2(positions.reduce((sum, p) => sum + (p.total ?? 0), 0));
}

/**
 * Applique des prix unitaires saisis (index → prix, null = vide) et recalcule chaque ligne et le total.
 * Un prix différent de celui enregistré marque la ligne comme modifiée.
 */
export function applyPrices(positions: EstimatePosition[], prices: Map<number, number | null>) {
  const updated = positions.map((p, i) => {
    if (!prices.has(i)) return { ...p, total: lineTotal(p.quantity, p.unit_price) };
    const unitPrice = prices.get(i) ?? null;
    const edited = p.edited || unitPrice !== p.unit_price;
    return { ...p, unit_price: unitPrice, total: lineTotal(p.quantity, unitPrice), ...(edited ? { edited: true } : {}) };
  });
  return { positions: updated, total: estimateTotal(updated) };
}
