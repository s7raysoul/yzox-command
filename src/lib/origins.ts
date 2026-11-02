import { CANTON_CODES } from "./referentiels";
import { UUID_RE } from "./validation";

// Page d'où l'on vient (`?depuis=`) : le retour d'une fiche y mène, et la coque y allume l'onglet. Un seul modèle de libellé,
// celui des retours qui existaient déjà : le nom de la page d'origine.

export const ORIGINS = {
  tri: { href: "/tri", label: "Tri" },
  accueil: { href: "/", label: "Accueil" },
  carte: { href: "/carte", label: "Carte" },
  projets: { href: "/projets", label: "Projets" },
  "a-valider": { href: "/a-valider", label: "À valider" },
  suivi: { href: "/suivi", label: "Suivi" },
} as const;

export type Origin = keyof typeof ORIGINS;

function isOrigin(value: string | null | undefined): value is Origin {
  return typeof value === "string" && Object.hasOwn(ORIGINS, value);
}

const VIEWS = new Set(["pertinents", "ferment", "nouveaux", "tous"]);
const KINDS = new Set(["enquete", "appel_offres"]);
const MAX_TEXT = 80;
const PAGE = 30;
const MAX_ROWS = 300;

/**
 * Requête de la liste de Projets réduite aux clés connues, valeurs bornées comme la page : vue et type connus, entreprise
 * en UUID, canton de la liste, commune et recherche coupées à 80 caractères, n multiple de 30 jusqu'à 300 (sinon 30).
 */
function cleanListQuery(query: URLSearchParams) {
  const clean = new URLSearchParams();
  for (const [key, raw] of query) {
    if (clean.has(key)) continue;
    const value = raw.trim();
    if (!value) continue;
    if (key === "vue" && VIEWS.has(value)) clean.set(key, value);
    else if (key === "entreprise" && UUID_RE.test(value)) clean.set(key, value);
    else if (key === "canton" && CANTON_CODES.includes(value)) clean.set(key, value);
    else if (key === "type" && KINDS.has(value)) clean.set(key, value);
    else if (key === "commune" || key === "q") clean.set(key, value.slice(0, MAX_TEXT));
    else if (key === "n") {
      const n = /^\d{1,3}$/.test(value) ? Number(value) : NaN;
      clean.set(key, String(n >= PAGE && n <= MAX_ROWS && n % PAGE === 0 ? n : PAGE));
    }
  }
  return clean;
}

/**
 * Retour vers l'origine (`?depuis=`) ; pour « projets », `liste` (la requête de la liste, encodée) est relue et restituée,
 * seulement avec les clés connues (vue, entreprise, canton, type, commune, q, n), valeurs bornées comme la page. null si inconnue.
 */
export function originHref(depuis: string | null, liste?: string | null): { href: string; label: string; origin: Origin } | null {
  if (!isOrigin(depuis)) return null;
  const { href, label } = ORIGINS[depuis];
  if (depuis !== "projets" || !liste) return { href, label, origin: depuis };
  const query = cleanListQuery(new URLSearchParams(liste)).toString();
  return { href: query ? `${href}?${query}` : href, label, origin: depuis };
}

/** Lien d'une ligne de Projets vers la fiche : `/projets/{id}?depuis=projets&liste=<requête encodée>`. */
export function projectLinkFromList(id: string, listQuery: URLSearchParams): string {
  const params = new URLSearchParams({ depuis: "projets" });
  const liste = cleanListQuery(listQuery).toString();
  if (liste) params.set("liste", liste);
  return `/projets/${id}?${params.toString()}`;
}
