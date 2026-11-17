import { parseSwissNumber, prixExact } from "./numbers";
import type { EstimatePosition } from "./positions";

// Les prix saisis dans le tableau du chiffrage (module pur). Chaque champ se rattache à son poste par sa feuille et sa ligne,
// jamais par son rang dans la liste : un chiffrage refait (autres postes, autre ordre) ne décale aucun prix. Le formulaire porte
// la date d'enregistrement du chiffrage qu'il montre ; si elle a changé, rien n'est écrit.

/** La clé stable d'un poste : le rang de sa feuille et sa ligne dans le fichier (« 2-14 »). */
export const clePoste = (p: Pick<EstimatePosition, "row" | "feuille_rang">) => `${p.feuille_rang ?? 1}-${p.row}`;

export const CHIFFRAGE_REFAIT = "Le chiffrage a été refait entre-temps : rechargez.";
const PRIX_MAX = 1_000_000_000;

/**
 * Les prix saisis (index du poste → prix, null = vide), d'après les champs « price_<clé> » du formulaire et la date « lu » du
 * chiffrage affiché ; une erreur en clair sinon (chiffrage refait, champ inconnu, prix illisible, négatif ou à plus de 4
 * décimales). Aucun champ inconnu n'est ignoré : il dit que le formulaire ne montre plus ce chiffrage.
 */
export function lirePrixSaisis(
  positions: readonly EstimatePosition[],
  champs: Iterable<[string, unknown]>,
  enregistreLe: string,
): { prices: Map<number, number | null> } | { error: string } {
  const indices = new Map<string, number>();
  positions.forEach((p, i) => indices.set(clePoste(p), i));
  if (indices.size !== positions.length) return { error: "Relancez le chiffrage de ce bordereau." };
  const liste = [...champs];
  const lu = liste.find(([nom]) => nom === "lu")?.[1];
  if (typeof lu !== "string" || lu !== enregistreLe) return { error: CHIFFRAGE_REFAIT };
  const prices = new Map<number, number | null>();
  for (const [nom, valeur] of liste) {
    if (!nom.startsWith("price_")) continue;
    const i = indices.get(nom.slice("price_".length));
    if (i === undefined || typeof valeur !== "string") return { error: CHIFFRAGE_REFAIT };
    const lu = lirePrix(positions[i], valeur);
    if ("error" in lu) return lu;
    prices.set(i, lu.prix);
  }
  return { prices };
}

/**
 * Un prix saisi pour un poste : null pour une case vide ; sinon un montant en CHF, positif, 4 décimales au plus. La même règle
 * pour le formulaire entier (lirePrixSaisis) et pour un prix gardé en quittant sa case (enregistrerUnPrix).
 */
export function lirePrix(p: Pick<EstimatePosition, "position" | "row">, valeur: string): { prix: number | null } | { error: string } {
  const label = p.position ?? `ligne ${p.row}`;
  const price = parseSwissNumber(valeur);
  if (price !== null && (Number.isNaN(price) || price < 0 || price > PRIX_MAX)) {
    return { error: `Prix invalide pour la position ${label} : indiquez un montant en CHF, par exemple 45.50.` };
  }
  if (price !== null && prixExact(price) !== price) {
    return { error: `Prix de la position ${label} : 4 décimales au plus (par exemple 0.0245).` };
  }
  return { prix: price };
}
