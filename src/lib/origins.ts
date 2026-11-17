import { UUID_RE } from "./validation";

// Page d'où l'on vient (`?depuis=`) : le retour d'une fiche y mène, et la coque y allume l'onglet. Un seul modèle de libellé,
// celui des retours qui existaient déjà : le nom de la page d'origine.

export const ORIGINS = {
  // L'ancien Tri mène à Nouveau (next.config.ts) : le retour aussi.
  tri: { href: "/chantiers?etape=nouveau", label: "Chantiers" },
  accueil: { href: "/", label: "Aujourd'hui" },
  carte: { href: "/carte", label: "Carte" },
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

/**
 * Retour vers l'origine (`?depuis=<origine>[:<id>]`) ; pour « architecte », un identifiant en UUID mène à sa fiche, sinon à
 * la liste. null si l'origine est inconnue (dont « projets », l'ancienne liste), ou si elle porte un identifiant qu'elle n'a pas.
 */
export function originHref(depuis: string | null): { href: string; label: string; origin: Origin } | null {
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
  return { href, label, origin: name };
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
