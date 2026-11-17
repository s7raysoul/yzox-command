import type { EtatTour } from "@/chantiers/tour";

// Le tour en cours, gardé dans l'onglet (second passage au navigateur, lot 6) : ouvrir la page d'un chantier depuis la carte, ou
// « Quitter » puis revenir, reprend le même tour à la même carte, avec son avancement (« 4 sur 12 », la barre) et son bilan ;
// sans cela, le tour se recomposait et repartait à « 1 sur 12 ». Module pur : la clé, la lecture protégée, la reprise. Rien en
// base. Un tour fini (la dernière carte passée) ne se reprend pas : le suivant se compose.

export const PREFIXE_EN_COURS = "tour:en-cours:";

export const cleEnCours = (jour: string, choix: string | null) => `${PREFIXE_EN_COURS}${jour}:${choix ?? "toutes"}`;

const listeDeCles = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every((x) => typeof x === "string") && v.length <= 100 ? (v as string[]) : null;

/** Lit un tour gardé ; illisible, d'une autre forme ou fini : null (le tour se compose, la page marche sans). */
export function lireEnCours(brut: string | null | undefined): EtatTour | null {
  if (!brut) return null;
  try {
    const v = JSON.parse(brut) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return null;
    const cles = listeDeCles(v.cles);
    const decidees = listeDeCles(v.decidees);
    const passees = listeDeCles(v.passees);
    const position = v.position;
    if (!cles || !decidees || !passees || typeof position !== "number" || !Number.isInteger(position)) return null;
    if (cles.length === 0 || position < 0 || position >= cles.length) return null;
    return { cles, position, decidees, passees };
  } catch {
    return null;
  }
}

/**
 * Ce que l'on garde : l'état, avec le bilan juste (une décision annulée compte comme passée : l'onglet rouvert ne sait plus
 * qu'elle a été annulée).
 */
export function aGarder(e: EtatTour, annulees: ReadonlySet<string>): string {
  const annuleesIci = e.decidees.filter((c) => annulees.has(c));
  return JSON.stringify({
    cles: e.cles,
    position: e.position,
    decidees: e.decidees.filter((c) => !annulees.has(c)),
    passees: [...e.passees, ...annuleesIci],
  });
}

/**
 * Le tour repris : les cartes déjà vues restent comptées (avant la place) ; celles à venir que la base ne rend plus (décidées
 * ailleurs, plus pressées) sont retirées. Plus rien à venir : null (le tour suivant se compose).
 */
export function reprendre(e: EtatTour, disponibles: ReadonlySet<string>): EtatTour | null {
  const vues = e.cles.slice(0, e.position);
  const aVenir = e.cles.slice(e.position).filter((c) => disponibles.has(c));
  if (aVenir.length === 0) return null;
  return { ...e, cles: [...vues, ...aVenir] };
}

/**
 * Arrivé à la carte groupée (après la dernière carte) : le tour fini est gardé à part, pour y revenir depuis la page d'un
 * chantier de la liste (ergonome 2, N5) ; sans cela, le retour recomposait un tour. Effacé quand la carte groupée a eu sa réponse.
 */
export const PREFIXE_GROUPEE = "tour:groupee:";

export const cleGroupee = (jour: string, choix: string | null) => `${PREFIXE_GROUPEE}${jour}:${choix ?? "toutes"}`;

/** Lit le tour gardé à la carte groupée : fini (toutes ses cartes vues) ou vide (la seule carte groupée) ; sinon null. */
export function lireGroupee(brut: string | null | undefined): EtatTour | null {
  if (!brut) return null;
  try {
    const v = JSON.parse(brut) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return null;
    const cles = listeDeCles(v.cles);
    const decidees = listeDeCles(v.decidees);
    const passees = listeDeCles(v.passees);
    if (!cles || !decidees || !passees || v.position !== cles.length) return null;
    return { cles, position: cles.length, decidees, passees };
  } catch {
    return null;
  }
}

/** Les clés d'un autre jour, à effacer (le stockage ne grossit jamais). */
export function clesEnCoursAnciennes(cles: readonly string[], jour: string): string[] {
  return cles.filter((k) =>
    [PREFIXE_EN_COURS, PREFIXE_GROUPEE].some((p) => k.startsWith(p) && !k.startsWith(`${p}${jour}:`)),
  );
}
