import { quandCourt } from "./chantiers";
import { communeLue, type LigneChantier } from "./rail";
import { parametresFiltres, type FiltresChantiers } from "./type-chantier";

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
export function adresseCommune(commune: string, canton: string, entreprise?: string | null, filtres: Partial<FiltresChantiers> = {}): string {
  const q = new URLSearchParams({ commune: communeLue(commune) ?? commune.trim(), canton, ...parametresFiltres(filtres) });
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

/** « à Cressier », « au Landeron », « aux Bayards » : la préposition qui va avec l'article de la commune. */
export function aLaCommune(commune: string): string {
  const nom = commune.trim();
  const le = /^Le\s+(.+)$/.exec(nom);
  if (le) return `au ${le[1]}`;
  const les = /^Les\s+(.+)$/.exec(nom);
  if (les) return `aux ${les[1]}`;
  return `à ${nom}`;
}

/** Le titre de la liste : « Chantiers à Cressier (NE) », « Chantiers au Landeron (NE) ». */
export function titreCommune(commune: string, canton: string): string {
  return `Chantiers ${aLaCommune(commune)} (${canton})`;
}

/**
 * La phrase sous le titre : tous les avis de la commune, et combien sont terminés sans décision (« 54 chantiers, dont 29
 * terminés »). Les nombres viennent de la même lecture que la liste (le total rendu, commune.termines).
 */
export function phraseCommune(total: number, termines: number): string {
  if (total === 0) return "Aucun chantier publié dans la commune.";
  const chantiers = `${total} ${total > 1 ? "chantiers" : "chantier"}`;
  if (termines <= 0) return `${chantiers}.`;
  if (termines >= total) return `${chantiers}, ${total > 1 ? "tous terminés" : "terminé"} sans décision.`;
  return `${chantiers}, dont ${termines} ${termines > 1 ? "terminés" : "terminé"} sans décision.`;
}

/** Le mot d'un avis terminé sans décision : « Enquête terminée », « Appel d'offres terminé ». */
export function motTermine(sorte: string): string {
  return sorte === "appel_offres" ? "Appel d'offres terminé" : "Enquête terminée";
}

/** Le jour où un avis a fermé : sa fin d'enquête ou son délai d'offre (la fin suivie de la ligne). */
function jourDeFin(l: Pick<LigneChantier, "echeance" | "finEnquete" | "delaiOffreJour">): string | null {
  return l.echeance?.jour ?? l.finEnquete ?? l.delaiOffreJour ?? null;
}

/** « Enquête terminée le 12 novembre », « Appel d'offres terminé le 3 novembre » ; sans date lisible, le mot seul. */
export function motTermineLe(l: Pick<LigneChantier, "sorte" | "echeance" | "finEnquete" | "delaiOffreJour">, aujourdhui: string): string {
  const quand = quandCourt(jourDeFin(l), aujourdhui);
  return quand ? `${motTermine(l.sorte)} ${quand}` : motTermine(l.sorte);
}

/**
 * Les lignes d'une commune rangées pour le patron, avec un seul mot pour ce qui est fermé sans décision :
 *  - enCours : sur une des cinq étapes ;
 *  - horsEtapes : sorties des étapes par une décision ou un geste (écarté, mis de côté, perdu, plus tard, délai manqué…) ;
 *  - termines : fermées sans décision, les récentes (« clos », fermées depuis moins de 7 jours) d'abord, puis les plus
 *    anciennes (« termine », rendues à part par la base).
 */
export function rangerCommune<L extends Pick<LigneChantier, "etape" | "horsRail">>(lignes: readonly L[], termines: readonly L[]): { enCours: L[]; horsEtapes: L[]; termines: L[] } {
  return {
    enCours: lignes.filter((l) => l.etape !== null),
    horsEtapes: lignes.filter((l) => l.etape === null && l.horsRail !== "clos"),
    termines: [...lignes.filter((l) => l.etape === null && l.horsRail === "clos"), ...termines],
  };
}

/** Au-delà de ce nombre, les avis terminés sont repliés sous leur titre (on vient d'abord pour les chantiers ouverts). */
export const TERMINES_DEPLIES = 5;

/** Une clé de commune sans son article du début (« le landeron » : « landeron » ; « l abbaye » : « abbaye »). */
function sansArticle(cle: string): string {
  return cle.replace(/^(le|la|les|l) (?=\S)/, "");
}

/**
 * Les communes des chantiers trouvés qui sont celle que l'on cherche (même clé), une par canton : Chercher propose d'ouvrir leur
 * liste. texte : ce qui a été tapé.
 */
export function communesCherchees(texte: string, chantiers: readonly { commune: string | null; canton: string | null }[]): { commune: string; canton: string }[] {
  const cle = sansArticle(cleCommune(texte));
  if (!cle) return [];
  const vues = new Map<string, { commune: string; canton: string }>();
  for (const c of chantiers) {
    // « landeron » trouve Le Landeron, « chaux de fonds » La Chaux-de-Fonds : l'article du début ne compte pas.
    if (!c.commune || !c.canton || sansArticle(cleCommune(c.commune)) !== cle) continue;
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

/**
 * La page suivante d'une commune (plus d'avis que n'en lit une page) : la même commune et le même canton, après la clé de la
 * dernière ligne montrée ; position : la place du premier avis de cette page (affichage seulement, « 501 à 854 »).
 */
export function adresseSuiteCommune(commune: string, canton: string, entreprise: string | null | undefined, cle: string, position: number, filtres: Partial<FiltresChantiers> = {}): string {
  const q = new URLSearchParams(adresseCommune(commune, canton, entreprise, filtres).split("?")[1]);
  q.set("apres", cle);
  q.set("p", String(position));
  return `/chantiers?${q.toString()}`;
}

/** « Avis 501 à 854 sur 854 » : la place des avis montrés quand la page ne commence pas au premier. */
export function plageCommune(position: number, montres: number, total: number): string {
  return `Avis ${position + 1} à ${position + montres} sur ${total}`;
}

/** Ce que vaut `depuis` sur un chantier ouvert depuis la liste d'une commune (lienChantier dans chantiers/commune.tsx). */
export const DEPUIS_COMMUNE = "chantiers:commune";

/**
 * Le retour d'un chantier ouvert depuis la liste d'une commune : la liste de sa commune (avec son canton), arrière dans
 * l'historique quand on en vient, sinon par son adresse (nouvel onglet, lien partagé). null : pas venu d'une commune, ou le
 * chantier n'a ni commune ni canton (le retour habituel s'applique).
 */
export function retourCommune(
  depuis: string | null,
  lieu: { commune: string | null; canton: string | null } | null | undefined,
  entreprise?: string | null,
  filtres?: Partial<FiltresChantiers>,
): { href: string; label: string; arriere: true } | null {
  if (depuis !== DEPUIS_COMMUNE || !lieu?.commune?.trim() || !lieu.canton) return null;
  const voulue = communeDemandee(lieu.commune, lieu.canton);
  return voulue ? { href: adresseCommune(voulue.commune, voulue.canton, entreprise, filtres), label: "la commune", arriere: true } : null;
}
