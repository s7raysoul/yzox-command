import { communeLue } from "./rail";

// La liste d'une commune (lot 7a, migration 20261117300000) : son adresse, ce qu'on lit de l'adresse, ses mots (module pur).
// Une commune va toujours avec son canton : Cressier NE n'est pas Cressier FR.

/** Codes des cantons suivis (le canton est comparé tel quel par la base). */
const CANTONS = ["VD", "FR", "GE", "NE"] as const;

/** Clé de comparaison d'une commune, comme commune_cle en SQL : sans canton entre parenthèses, casse, accents, tirets. */
export function cleCommune(nom: string): string {
  return (communeLue(nom) ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** L'adresse de la liste d'une commune dans Chantiers (« Carouge (GE) » s'écrit « Carouge » : le canton est à part). */
export function adresseCommune(commune: string, canton: string, entreprise?: string | null): string {
  const q = new URLSearchParams({ commune: communeLue(commune) ?? commune.trim(), canton });
  if (entreprise) q.set("entreprise", entreprise);
  return `/chantiers?${q.toString()}`;
}

/** La commune et le canton lus dans l'adresse : les deux, ou rien (jamais l'un sans l'autre, jamais un canton inconnu). */
export function communeDemandee(commune: unknown, canton: unknown): { commune: string; canton: string } | null {
  const c = typeof commune === "string" ? (communeLue(commune.slice(0, 80)) ?? "") : "";
  const k = typeof canton === "string" ? canton.trim().toUpperCase() : "";
  if (!c || !(CANTONS as readonly string[]).includes(k)) return null;
  return { commune: c, canton: k };
}

/** Le titre de la liste : « Chantiers à Cressier (NE) ». */
export function titreCommune(commune: string, canton: string): string {
  return `Chantiers à ${commune} (${canton})`;
}

/**
 * La phrase sous le titre : combien sont sur vos listes, et combien d'avis la commune compte en tout quand c'est plus (ceux
 * qui ne sont sur aucune liste : pas encore à trier, autre métier…). Les nombres viennent de la même lecture que la liste.
 */
export function phraseCommune(total: number, connus: number): string {
  const liste = total === 0 ? "Aucun chantier sur vos listes" : `${total} ${total > 1 ? "chantiers" : "chantier"} sur vos listes`;
  if (connus > total) return `${liste}, sur ${connus} ${connus > 1 ? "avis publiés" : "avis publié"} dans la commune.`;
  return `${liste}.`;
}

/**
 * Les communes des chantiers trouvés qui sont celle que l'on cherche (même clé), une par canton : Chercher propose d'ouvrir leur
 * liste. texte : ce qui a été tapé.
 */
export function communesCherchees(texte: string, chantiers: readonly { commune: string | null; canton: string | null }[]): { commune: string; canton: string }[] {
  const cle = cleCommune(texte);
  if (!cle) return [];
  const vues = new Map<string, { commune: string; canton: string }>();
  for (const c of chantiers) {
    if (!c.commune || !c.canton || cleCommune(c.commune) !== cle) continue;
    const k = `${c.canton}:${cle}`;
    if (!vues.has(k)) vues.set(k, { commune: communeLue(c.commune) ?? c.commune, canton: c.canton });
  }
  return [...vues.values()];
}

/**
 * La règle des étapes avec « Toutes » (formes-recherche.md) : un chantier se range à l'étape la plus avancée parmi les
 * entreprises ; une entreprise seule le voit à la sienne. Dite sous les nombres de « Toutes », pour qu'on n'additionne pas.
 * null avec une entreprise choisie.
 */
export function regleToutes(entrepriseChoisie: string | null): string | null {
  if (entrepriseChoisie) return null;
  return "Avec toutes les entreprises, un chantier compte une fois, à l'étape la plus avancée : ce n'est pas la somme de chaque entreprise.";
}
