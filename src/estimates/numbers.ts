// Nombres et unités des séries de prix (module sans dépendance : utilisable aussi côté navigateur).

/**
 * Lit un nombre écrit à la suisse : « 1'234.50 », « 1’234.50 », « 1 234,50 » (espaces insécables compris), « 1234,5 »,
 * « CHF 12.– ». Vide → null ; illisible → NaN.
 */
export function parseSwissNumber(value: string | number | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  let text = (value ?? "").trim();
  if (!text) return null;
  text = text
    .replace(/^(chf|fr\.)\s*/i, "")
    .replace(/\s*chf$/i, "")
    .replace(/[\s'’]/g, "")
    .replace(/[.,][-–—]$/, "")
    .replace(/^[−–]/, "-");
  // Avec virgule et point, le dernier des deux sépare les décimales.
  const decimal = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  if (decimal >= 0) text = `${text.slice(0, decimal).replace(/[.,]/g, "")}.${text.slice(decimal + 1)}`;
  return /^-?\d+(\.\d+)?$/.test(text) || /^-?\.\d+$/.test(text) ? Number(text) : NaN;
}

/** Le prix tel que le chiffrage le montre et l'offre le compte : jusqu'à 4 décimales (0.024 reste 0.024). */
export function prixExact(prix: number): number {
  return Math.round(Number((prix * 10_000).toPrecision(15))) / 10_000;
}

/** Arrondi au centime ; toPrecision efface l'erreur des flottants (0.69 × 45.5 = 31.394999… doit donner 31.40). */
export function round2(value: number) {
  return Math.round(Number((value * 100).toPrecision(15))) / 100;
}

// Unités équivalentes : m2 = m² = qm, pce = p = pièce = st, m = ml = m1, fft = forfait = gl…
const UNIT_ALIASES: [string, RegExp][] = [
  ["m2", /^(m2|m²|qm|mq|m carre)$/],
  ["m3", /^(m3|m³|cbm|mc|m cube)$/],
  ["m", /^(m|ml|m1|m'|m’|lm|lfm|m lin|metre|metres|mètre|mètres)$/],
  ["pce", /^(p|pc|pce|pces|pièce|pièces|piece|pieces|st|stk|stück|u|un|unite|unité|nb|nbre)$/],
  ["h", /^(h|hr|heure|heures|std)$/],
  ["fft", /^(fft|ft|forfait|gl|global|ens|ensemble|pauschal|psch)$/],
  ["kg", /^(kg|kilo|kilos)$/],
  ["t", /^(t|to|tonne|tonnes)$/],
  ["l", /^(l|lt|litre|litres)$/],
  ["j", /^(j|jour|jours|jr)$/],
];

/** Unité ramenée à une forme commune, ou null si elle est inconnue (on ne compare alors pas). */
export function normalizeUnit(unit: string | null | undefined) {
  // « Pce(s) », « Pièce(s) », « Jour(s) » : le pluriel entre parenthèses, tel que des devis l'impriment, est retiré.
  const text = (unit ?? "").toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim().replace(/\s*\(s\)$/, "");
  if (!text) return null;
  return UNIT_ALIASES.find(([, re]) => re.test(text))?.[0] ?? null;
}

// Formatage fait à la main (et non avec Intl) : le serveur et les navigateurs n'ont pas les mêmes données de langue
// pour fr-CH, ce qui ferait différer le rendu serveur et le rendu navigateur. Écriture suisse : 1'234.50.
function swiss(value: number, decimals: number, keepZeros: boolean) {
  const [int, dec = ""] = Math.abs(value).toFixed(decimals).split(".");
  const fraction = keepZeros ? dec : dec.replace(/0+$/, "");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  return `${value < 0 && Number(`${int}.${dec || 0}`) !== 0 ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}

/** Quantité avec au plus trois décimales : « 1'250 », « 45.5 ». */
export function formatQuantity(value: number) {
  return swiss(value, 3, false);
}

/** Montant à deux décimales, sans symbole : « 31'896.50 ». */
export function formatAmount(value: number) {
  return swiss(value, 2, true);
}

/** Décompte : « 1'061 », « 36 ». Remplace toLocaleString("fr-CH") à l'écran (serveur et navigateur écrivent pareil). */
export function formatCount(value: number) {
  return swiss(value, 0, false);
}

/**
 * Variation de prix saisie comme « 2.5 », « +2,5 » ou « -1 % » : entre -50 et +100, deux décimales au plus
 * (la fonction SQL index_price_items applique les mêmes limites).
 */
export function parsePercent(value: string): { value: number } | { error: string } {
  const percent = parseSwissNumber(value.trim().replace(/\s*%$/, "").replace(/^\+\s*/, ""));
  if (percent === null) return { error: "Indiquez la variation en pour cent." };
  if (Number.isNaN(percent)) return { error: "Variation illisible : écrivez par exemple 2.5 ou -1." };
  if (percent === 0) return { error: "Indiquez une variation différente de 0." };
  if (percent < -50 || percent > 100) return { error: "La variation doit être comprise entre -50 % et +100 %." };
  if (Math.abs(percent * 100 - Math.round(percent * 100)) > 1e-6) return { error: "Indiquez la variation avec deux décimales au plus." };
  return { value: Math.round(percent * 100) / 100 };
}

/** Variation signée : « +2.5 % », « -1 % ». */
export function formatPercent(percent: number) {
  return `${percent > 0 ? "+" : ""}${formatQuantity(percent)} %`;
}

/**
 * Prix après variation, arrondi comme dans index_price_items (aperçu avant de l'appliquer) : au centime, ou à la précision
 * d'origine (4 décimales au plus) pour les petits prix comme 0.024 CHF/kg, qu'un arrondi plus grossier mettrait à 0.
 */
export function indexPrice(price: number, percent: number) {
  const decimals = Math.min(4, Math.max(2, String(price).split(".")[1]?.length ?? 0));
  const factor = 10 ** decimals;
  return Math.max(0, Math.round(Number((price * (1 + percent / 100) * factor).toPrecision(12))) / factor);
}

/**
 * La limite d'un prix unitaire, la même partout (la saisie dans l'offre, la bibliothèque de prix, le remplissage du bordereau) :
 * au-delà, c'est une erreur de saisie ou de lecture. Dix millions de CHF par unité couvre un forfait d'un grand chantier.
 */
export const PRIX_UNITAIRE_MAX = 10_000_000;
/** « 10 000 000 CHF » : la limite dite au patron. */
export const PRIX_UNITAIRE_MAX_TEXTE = "10 000 000 CHF";
