import { PRIX_UNITAIRE_MAX, PRIX_UNITAIRE_MAX_TEXTE, parseSwissNumber, prixExact } from "./numbers";
import type { EstimatePosition } from "./positions";

// Les prix saisis dans le tableau du chiffrage (module pur). Chaque champ se rattache à son poste par sa feuille et sa ligne,
// jamais par son rang dans la liste : un chiffrage refait (autres postes, autre ordre) ne décale aucun prix. Le formulaire porte
// la date d'enregistrement du chiffrage qu'il montre ; si elle a changé, rien n'est écrit.

/** La clé stable d'un poste : le rang de sa feuille et sa ligne dans le fichier (« 2-14 »). */
export const clePoste = (p: Pick<EstimatePosition, "row" | "feuille_rang">) => `${p.feuille_rang ?? 1}-${p.row}`;

export const CHIFFRAGE_REFAIT = "Le chiffrage a été refait entre-temps : rechargez.";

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
  if (price !== null && (Number.isNaN(price) || price < 0)) {
    return { error: `Prix invalide pour la position ${label} : indiquez un montant en CHF, par exemple 45.50.` };
  }
  // La même limite que le remplissage du bordereau (PRIX_UNITAIRE_MAX) : jamais un prix accepté ici puis refusé au fichier.
  if (price !== null && price > PRIX_UNITAIRE_MAX) {
    return { error: `Prix trop élevé pour la position ${label} : ${PRIX_UNITAIRE_MAX_TEXTE} au plus par unité. Vérifiez le montant.` };
  }
  if (price !== null && prixExact(price) !== price) {
    return { error: `Prix de la position ${label} : 4 décimales au plus (par exemple 0.0245).` };
  }
  return { prix: price };
}

/**
 * Le bordereau téléchargé n'a peut-être plus les bons prix (bordereauPerime) : le chiffrage a changé après le dernier
 * téléchargement. La base garde la date d'enregistrement (updated_at) quand seuls la confirmation et le téléchargement
 * changent (20261117310000) ; une date plus récente que le téléchargement dit donc qu'autre chose a changé depuis : un prix
 * (le cas visé), ou, plus rarement, l'échec d'une relance du chiffrage. Dans le doute, il est dit périmé (le retélécharger
 * ne coûte rien ; garder un fichier faux coûte une offre). Jamais téléchargé : false.
 */
export function bordereauPerime(e: { updated_at: string; bordereau_telecharge_le?: string | null; version?: number | null; bordereau_telecharge_version?: number | null }): boolean {
  if (!e.bordereau_telecharge_le) return false;
  // 20261117340000 : la version du fichier téléchargé, comparée à celle du chiffrage (sans course possible : la version lue pour
  // fabriquer le fichier est celle qui est gardée). Sans elles (base pas à jour, ancien téléchargement), les dates.
  if (typeof e.version === "number" && typeof e.bordereau_telecharge_version === "number") return e.bordereau_telecharge_version < e.version;
  const modifie = Date.parse(e.updated_at);
  const telecharge = Date.parse(e.bordereau_telecharge_le);
  return Number.isFinite(modifie) && Number.isFinite(telecharge) && modifie > telecharge;
}
