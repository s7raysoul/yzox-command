// Les chantiers passés aujourd'hui dans le tour, gardés sur l'appareil (relecture de l'ergonome, lot 6) : « Quitter » puis
// revenir reprend où l'on s'était arrêté, sans remontrer les cartes passées ; elles reviennent au tour du lendemain, ou par
// « Revoir les chantiers passés ». Module pur : la clé, la lecture protégée, l'écriture (rien en base).

/** Le préfixe des clés : une par jour et par choix d'entreprises (« toutes » ou l'identifiant). */
export const PREFIXE_PASSES = "tour:passes:";

export const clePasses = (jour: string, choix: string | null) => `${PREFIXE_PASSES}${jour}:${choix ?? "toutes"}`;

/** Lit la liste gardée ; illisible ou absente : aucune (la page marche sans). */
export function lirePasses(brut: string | null | undefined): string[] {
  if (!brut) return [];
  try {
    const v: unknown = JSON.parse(brut);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
  } catch {
    return [];
  }
}

/** La liste après un « Passer » (sans doublon). */
export function avecPasse(liste: readonly string[], cle: string): string[] {
  return liste.includes(cle) ? [...liste] : [...liste, cle];
}

/** Les clés d'un autre jour, à effacer (le stockage ne grossit jamais). */
export function clesAnciennes(cles: readonly string[], jour: string): string[] {
  return cles.filter((k) => k.startsWith(PREFIXE_PASSES) && !k.startsWith(`${PREFIXE_PASSES}${jour}:`));
}
