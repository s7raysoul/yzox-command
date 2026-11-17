import { LIEN_TOUTES } from "@/companies/choix";
import { CANTON_CODES } from "./referentiels";
import { UUID_RE } from "./validation";

// Page d'où l'on vient (`?depuis=`) : le retour d'une fiche y mène, et la coque y allume l'onglet. Un seul modèle de libellé,
// celui des retours qui existaient déjà : le nom de la page d'origine.

export const ORIGINS = {
  // L'ancien Tri mène à Nouveau (next.config.ts) : le retour aussi.
  tri: { href: "/chantiers?etape=nouveau", label: "Chantiers" },
  accueil: { href: "/", label: "Aujourd'hui" },
  carte: { href: "/carte", label: "Carte" },
  projets: { href: "/projets", label: "Chantiers" },
  // Venu des anciens écrans « À valider » et « Suivi » : le retour mène à ce qui les remplace.
  "a-valider": { href: "/lettres-et-offres", label: "Vos lettres et offres" },
  suivi: { href: "/chantiers?etape=devis", label: "Devis" },
  agenda: { href: "/agenda", label: "Délais" },
  statistiques: { href: "/statistiques", label: "Statistiques" },
  // Avec identifiant (`depuis=architecte:<uuid>`), le retour mène à la fiche de l'architecte quitté, pas à la liste.
  architecte: { href: "/architectes", label: "Architecte" },
} as const;

export type Origin = keyof typeof ORIGINS;

function isOrigin(value: string | null | undefined): value is Origin {
  return typeof value === "string" && Object.hasOwn(ORIGINS, value);
}

// Seule l'origine « architecte » porte un identifiant : sa fiche est l'adresse du retour.
const WITH_ID: ReadonlySet<Origin> = new Set(["architecte"]);

const VIEWS = new Set(["pertinents", "ferment", "nouveaux", "tous"]);
const KINDS = new Set(["enquete", "appel_offres"]);
const ETATS = new Set(["a_trier", "gardes", "plus_tard", "ecartes", "fermes_sans_decision"]);
const MAX_TEXT = 80;
const PAGE = 30;
const MAX_ROWS = 300;

/**
 * Requête de la liste de Projets réduite aux clés connues, valeurs bornées comme la page : vue, type et état du registre
 * connus, entreprise en UUID ou « toutes » (le lien de la liste : le retour rend la même portée), canton de la liste,
 * commune et recherche coupées à 80 caractères, n multiple de 30 jusqu'à 300 (sinon 30).
 */
function cleanListQuery(query: URLSearchParams) {
  const clean = new URLSearchParams();
  for (const [key, raw] of query) {
    if (clean.has(key)) continue;
    const value = raw.trim();
    if (!value) continue;
    if (key === "vue" && VIEWS.has(value)) clean.set(key, value);
    else if (key === "etat" && ETATS.has(value)) clean.set(key, value);
    else if (key === "entreprise" && (UUID_RE.test(value) || value === LIEN_TOUTES)) clean.set(key, value);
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
 * Retour vers l'origine (`?depuis=<origine>[:<id>]`) ; pour « projets », `liste` (la requête de la liste, encodée) est relue
 * et restituée, seulement avec les clés connues (vue, etat, entreprise, canton, type, commune, q, n), valeurs bornées comme
 * la page ; pour « architecte », un identifiant en UUID mène à sa fiche, sinon à la liste. null si l'origine est inconnue,
 * ou si elle porte un identifiant qu'elle n'a pas.
 */
export function originHref(depuis: string | null, liste?: string | null): { href: string; label: string; origin: Origin } | null {
  if (typeof depuis !== "string") return null;
  const colon = depuis.indexOf(":");
  const name = colon === -1 ? depuis : depuis.slice(0, colon);
  if (!isOrigin(name)) return null;
  const { href, label } = ORIGINS[name];
  if (colon !== -1) {
    if (!WITH_ID.has(name)) return null;
    const id = depuis.slice(colon + 1);
    return { href: UUID_RE.test(id) ? `${href}/${id}` : href, label, origin: name };
  }
  if (name !== "projets" || !liste) return { href, label, origin: name };
  const query = cleanListQuery(new URLSearchParams(liste)).toString();
  return { href: query ? `${href}?${query}` : href, label, origin: name };
}

/**
 * Ajoute (ou remplace) depuis=<origin>[:<id>] dans la requête de href, avant le # éventuel ; les autres clés restent dans
 * leur ordre. L'identifiant n'est écrit que pour une origine qui en porte un (« architecte »).
 */
export function withOrigin(href: string, origin: Origin, id?: string): string {
  const hash = href.indexOf("#");
  const fragment = hash === -1 ? "" : href.slice(hash);
  const beforeHash = hash === -1 ? href : href.slice(0, hash);
  const mark = beforeHash.indexOf("?");
  const path = mark === -1 ? beforeHash : beforeHash.slice(0, mark);
  const params = new URLSearchParams(mark === -1 ? "" : beforeHash.slice(mark + 1));
  params.set("depuis", id && WITH_ID.has(origin) ? `${origin}:${id}` : origin);
  return `${path}?${params.toString()}${fragment}`;
}

/**
 * Valeur de `depuis` à reposer sur un lien sortant : « architecte:<uuid> » quand l'identifiant est un UUID, sinon le nom de
 * l'origine connue, sinon null. Refaire le paramètre avec le seul nom perdrait la fiche de l'architecte au deuxième clic.
 */
export function originParam(depuis: string | null): string | null {
  const origin = originHref(depuis)?.origin;
  if (!origin || depuis === null) return null;
  const colon = depuis.indexOf(":");
  const id = colon === -1 ? "" : depuis.slice(colon + 1);
  return UUID_RE.test(id) ? `${origin}:${id}` : origin;
}

/**
 * Lien sortant d'une page ouverte depuis une origine (`depuis`, tel que reçu) : il garde cette origine, identifiant compris
 * (UUID seulement), pour que la page suivante revienne au même endroit ; href nu si l'origine est inconnue.
 */
export function keepOrigin(href: string, depuis: string | null): string {
  const origin = originHref(depuis)?.origin;
  const param = originParam(depuis);
  if (!origin || !param) return href;
  const colon = param.indexOf(":");
  return withOrigin(href, origin, colon === -1 ? undefined : param.slice(colon + 1));
}

/** Lien d'une ligne de Projets vers la page du chantier : `/chantiers/{id}?depuis=projets&liste=<requête encodée>`. */
export function projectLinkFromList(id: string, listQuery: URLSearchParams): string {
  const params = new URLSearchParams({ depuis: "projets" });
  const liste = cleanListQuery(listQuery).toString();
  if (liste) params.set("liste", liste);
  return `/chantiers/${id}?${params.toString()}`;
}
