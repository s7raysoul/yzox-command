// Image d'ambiance de l'espace client du devis : une photo du métier de l'entreprise, choisie d'après ses codes CFC
// (fichiers de public/ambiance). Module sans dépendance serveur.

export type Ambiance = "charpente" | "sanitaire" | "menuiserie" | "carrelage" | "peinture" | "general";

// Préfixe CFC et métier ; le préfixe le plus long l'emporte (258 est de la menuiserie, pas du sanitaire comme 25).
const RULES: [string, Ambiance][] = [
  ["214", "charpente"],
  ["224", "charpente"],
  ["24", "sanitaire"],
  ["25", "sanitaire"],
  ["273", "menuiserie"],
  ["258", "menuiserie"],
  ["281", "carrelage"],
  ["282", "carrelage"],
  ["271", "peinture"],
  ["285", "peinture"],
  ["227", "peinture"],
];

function ambianceOfCode(code: string): Ambiance | null {
  let best: [string, Ambiance] | null = null;
  for (const rule of RULES) {
    if (code.startsWith(rule[0]) && (!best || rule[0].length > best[0].length)) best = rule;
  }
  return best?.[1] ?? null;
}

/** Métier le plus représenté parmi les codes CFC de l'entreprise (à égalité, le premier de sa liste), sinon « general ». */
export function ambianceFor(cfcCodes: readonly string[]): Ambiance {
  const counts = new Map<Ambiance, number>();
  for (const code of cfcCodes) {
    const ambiance = ambianceOfCode(code.trim());
    if (ambiance) counts.set(ambiance, (counts.get(ambiance) ?? 0) + 1);
  }
  let chosen: Ambiance = "general";
  let max = 0;
  // Map garde l'ordre de première apparition : à égalité, le premier métier de la liste reste choisi.
  for (const [ambiance, count] of counts) {
    if (count > max) [chosen, max] = [ambiance, count];
  }
  return chosen;
}

export function ambianceSrc(ambiance: Ambiance) {
  return `/ambiance/${ambiance}.jpg`;
}
