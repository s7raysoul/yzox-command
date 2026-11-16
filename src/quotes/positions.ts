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
  /** Question de l'IA sur ce poste (lecture des plans, troisième vague) ; absente : rien à demander. */
  question?: QuestionDuPoste;
};

/**
 * Une question simple de l'IA sur un poste, et les réponses possibles : une quantité, ou un article de la bibliothèque
 * (identifiant, désignation, unité et prix relus à la réception). Jamais montrée au client.
 */
export type QuestionDuPoste = {
  texte: string;
  choix: { libelle: string; quantite?: number; article?: { id: string; designation: string; unit: string | null; unit_price: number } }[];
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
 * Rabais et escompte d'un devis (deuxième vague du lot 5) : rien par défaut. Le rabais se retire du total des travaux, en
 * pour cent ou en montant ; l'escompte (pour cent du TTC, délai en jours) s'écrit sous le total, sans le changer.
 */
export type Remise = {
  rabais: { sorte: "pourcent" | "montant"; valeur: number } | null;
  escompte: { pourcent: number; jours: number } | null;
};

export const SANS_REMISE: Remise = { rabais: null, escompte: null };

/** Colonnes de quotes que lit remiseDuDevis : à ajouter aux lectures qui calculent des montants. */
export const COLONNES_REMISE = "discount_kind, discount_value, cash_discount_percent, cash_discount_days";

type ColonnesRemise = {
  discount_kind?: string | null;
  discount_value?: number | string | null;
  cash_discount_percent?: number | string | null;
  cash_discount_days?: number | null;
};

function positif(valeur: unknown) {
  const n = Number(valeur);
  return valeur !== null && valeur !== undefined && Number.isFinite(n) && n > 0 ? n : null;
}

/** Rabais et escompte enregistrés sur le devis (colonnes nulles : aucun). Une valeur illisible compte comme absente. */
export function remiseDuDevis(q: ColonnesRemise): Remise {
  const valeur = positif(q.discount_value);
  const pourcent = positif(q.cash_discount_percent);
  const jours = positif(q.cash_discount_days);
  return {
    rabais: valeur !== null && (q.discount_kind === "pourcent" || q.discount_kind === "montant") ? { sorte: q.discount_kind, valeur } : null,
    escompte: pourcent !== null && jours !== null ? { pourcent, jours: Math.trunc(jours) } : null,
  };
}

/**
 * Totaux du devis, seule règle de calcul de l'application, de la page du client, du PDF et de l'Excel. Les options n'y
 * entrent que si le client les a choisies (`chosen` : rangs des postes) ; sans choix, c'est le devis de base.
 *   travaux : somme des lignes chiffrées, au centime ;
 *   rabais : pour cent des travaux arrondi aux 5 centimes, ou montant tapé (au centime), jamais plus que les travaux ;
 *   net (HT) : travaux − rabais, au centime ; vat : TVA 8.1 % du HT arrondie aux 5 centimes ; gross (TTC) : net + TVA ;
 *   escompte : pour cent du TTC arrondi aux 5 centimes, et le montant à payer dans le délai (le TTC ne change pas).
 * Sans remise, net, vat et gross sont ceux d'avant la deuxième vague, au centime près.
 */
export function quoteTotals(
  positions: Pick<QuotePosition, "total" | "unit_price" | "option">[],
  chosen: ReadonlySet<number> = new Set(),
  remise: Remise = SANS_REMISE,
) {
  const counted = positions.filter((p, i) => !p.option || chosen.has(i));
  const travaux = round2(counted.reduce((sum, p) => sum + (p.total ?? 0), 0));
  const r = remise.rabais;
  const rabais = r ? Math.min(Math.max(travaux, 0), r.sorte === "pourcent" ? round05((travaux * Math.min(r.valeur, 100)) / 100) : round2(r.valeur)) : 0;
  const net = round2(travaux - rabais);
  const vat = round05(net * VAT_RATE);
  const gross = round2(net + vat);
  const e = remise.escompte;
  const escompte = e ? { pourcent: e.pourcent, jours: e.jours, montant: round05((gross * e.pourcent) / 100), apres: 0 } : null;
  if (escompte) escompte.apres = round2(gross - escompte.montant);
  return { travaux, rabais, net, vat, gross, escompte, missing: counted.filter((p) => p.unit_price === null).length };
}

/** « 5 % », « 2.5 % » : un pourcentage écrit pour le client. */
export function pourcentEcrit(valeur: number) {
  return `${String(Math.round(valeur * 100) / 100)} %`;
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
