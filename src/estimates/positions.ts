import { parseSwissNumber, round2 } from "./numbers";
import { DESIGNATION, UNIT, findHeader, referenceCase, type ColumnSpec, type EtatCase, type Feuille, type Table } from "./sheet";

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
  // Où est le poste dans le fichier de l'adjudicateur (lecture fidèle, pour remplir son bordereau sans rien abîmer) :
  /** Nom et rang (1 pour la première) de la feuille. */
  feuille?: string;
  feuille_rang?: number;
  /** La case du prix unitaire (« E12 ») ; null : pas de colonne de prix dans cette feuille. */
  case_prix?: string | null;
  /** La case du montant (« F12 »), s'il y a une colonne de montant. */
  case_total?: string | null;
  /** L'état de la case du prix à la lecture, et si la feuille protégée la verrouille. */
  etat_case_prix?: EtatCase | null;
  case_verrouillee?: boolean;
};

/** Un poste qui demande un prix mais n'a pas de quantité (« p.m. », prix seul) : jamais rapproché, signalé à part. */
export type PosteSansQuantite = { feuille: string; feuille_rang: number; row: number; position: string | null; designation: string; unit: string | null; case_prix: string | null };

// Série de prix : n° de position, désignation, quantité, unité.
const POSITION_COLUMNS: ColumnSpec[] = [
  { key: "position", label: "Position", pattern: /^(position|pos|n|no|nr|num|numero|art|article)\b/ },
  { key: "designation", label: "Désignation", pattern: DESIGNATION, required: true },
  { key: "quantity", label: "Quantité", pattern: /^(quantite|quantites|qte|qtes|qt|quant|quantity|menge|nombre)\b/, required: true },
  { key: "unit", label: "Unité", pattern: UNIT },
  // Facultatives : les cases à remplir du bordereau. « Prix » seul convient, mais pas « Prix total » ni « Prix global ».
  { key: "price", label: "Prix unitaire", pattern: /^(prix unitaire|prix unit|p u|pu|e p|ep|einheitspreis|prix(?! (total|global)))\b/ },
  { key: "total", label: "Montant", pattern: /^(montant|prix total|total|prix global|gesamtpreis|betrag)\b/ },
];
// Numéro d'article d'un bordereau (CAN/NPK « 111.112 », « 281.100 ») : une ligne qui le porte, avec une unité mais sans
// quantité, est un poste sans quantité, pas un titre de chapitre.
const NUMERO_ARTICLE = /^\d{1,4}(\.\d{1,4}){1,3}$/;

// Lignes de récapitulation : ni position ni titre de chapitre.
const SUMMARY_ROW = /^(sous[\s-]?total|total|report|a reporter|à reporter|montant|récapitulation|recapitulation)\b/i;
// Forfait écrit en toutes lettres dans la colonne des quantités : une unité.
const LUMP_SUM = /^(fft|ft|forfait|gl|global|ens|ensemble)\.?$/i;
const QUANTITY_WITH_UNIT = /^([\d'’\s.,]*\d)\s*([a-zA-Zµ²³][\w²³'’ .]{0,9})$/;

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

type Lecture = { positions: EstimatePosition[]; sansQuantite: PosteSansQuantite[]; skipped: number; truncated: boolean };

/**
 * Les positions d'une feuille, à partir de sa ligne d'en-tête. Une ligne avec une désignation mais sans quantité est un titre
 * de chapitre : elle sert de contexte aux positions suivantes (et, si elle porte un numéro d'article et une unité, elle est
 * aussi notée « sans quantité »). Quantité nulle, négative ou illisible : ligne ignorée. feuille : pour noter la case du prix.
 */
function lireFeuille(rows: Table, header: { row: number; columns: Record<string, number> }, feuille: Feuille | null, deja: number): Lecture {
  const { columns } = header;
  const cell = (row: string[], key: string) => (columns[key] === undefined ? "" : (row[columns[key]] ?? "").trim());
  const caseDe = (key: string, r: number) => (columns[key] === undefined ? null : referenceCase(r, columns[key] + 1));

  const positions: EstimatePosition[] = [];
  const sansQuantite: PosteSansQuantite[] = [];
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
      if (feuille && NUMERO_ARTICLE.test(position) && cell(row, "unit")) {
        sansQuantite.push({
          feuille: feuille.nom,
          feuille_rang: feuille.rang,
          row: r + 1,
          position,
          designation: clip(designation, MAX_DESIGNATION),
          unit: clip(cell(row, "unit"), 20),
          case_prix: caseDe("price", r + 1),
        });
      }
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
    if (deja + positions.length >= MAX_POSITIONS) {
      truncated = true;
      break;
    }
    const casePrix = caseDe("price", r + 1);
    const info = feuille && casePrix ? feuille.infoCase(r + 1, columns.price + 1) : null;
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
      ...(feuille
        ? {
            feuille: feuille.nom,
            feuille_rang: feuille.rang,
            case_prix: casePrix,
            case_total: caseDe("total", r + 1),
            etat_case_prix: info?.etat ?? null,
            case_verrouillee: info?.verrouillee ?? false,
          }
        : {}),
    });
    lastWasPosition = true;
  }
  return { positions, sansQuantite, skipped, truncated };
}

/** Positions d'une série de prix lue comme un seul tableau (CSV, ou première feuille). */
export function parsePositions(rows: Table) {
  const header = findHeader(rows, POSITION_COLUMNS);
  if ("error" in header) throw new Error(header.error);
  const { positions, skipped, truncated } = lireFeuille(rows, header, null, 0);
  return { positions, skipped, truncated };
}

/**
 * Positions d'une série de prix sur toutes ses feuilles (une page de garde, une feuille par CFC, une récapitulation) : chaque
 * feuille qui a sa ligne d'en-tête (Désignation et Quantité) donne ses postes, avec la feuille et la case de leur prix. Aucune
 * feuille lisible : l'erreur de la première feuille qui contient des données.
 */
export function parsePositionsDuClasseur(feuilles: Feuille[]) {
  const lu: Lecture = { positions: [], sansQuantite: [], skipped: 0, truncated: false };
  let premiereErreur: string | null = null;
  let lues = 0;
  for (const feuille of feuilles) {
    if (!feuille.rows.some((r) => r.some(Boolean))) continue;
    const header = findHeader(feuille.rows, POSITION_COLUMNS);
    if ("error" in header) {
      premiereErreur ??= header.error;
      continue;
    }
    lues++;
    const f = lireFeuille(feuille.rows, header, feuille, lu.positions.length);
    lu.positions.push(...f.positions);
    lu.sansQuantite.push(...f.sansQuantite);
    lu.skipped += f.skipped;
    if (f.truncated) {
      lu.truncated = true;
      break;
    }
  }
  if (lues === 0) throw new Error(premiereErreur ?? "Le fichier semble vide.");
  return lu;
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
