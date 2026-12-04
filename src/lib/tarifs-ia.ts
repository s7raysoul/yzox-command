// Les tarifs du service d'IA, à un seul endroit (module pur, sans Next : les tâches de fond le chargent).
//
// Source : la page officielle des tarifs d'Anthropic, https://platform.claude.com/docs/en/about-claude/pricing, lue le
// 4.12.2026 :
//   - Claude Opus 5.5 : 4 $ / million de jetons d'entrée, 20 $ en sortie ; lecture du cache 0,20 $ (0,05 × l'entrée) ;
//   - Claude Sonnet 5.5 : 2 $ en entrée, 10 $ en sortie ; lecture du cache 0,10 $ (0,05 × l'entrée) ;
//   - Claude Haiku 5.5 (requêtes de moins de 100 000 jetons) : 0,10 $ en entrée, 0,50 $ en sortie ; lecture du cache 0,01 $ ;
//   - écriture dans le cache (5 minutes) : 1,25 × l'entrée, pour tous ;
//   - recherche web (outil web_search) : 10 $ pour 1 000 recherches, en plus des jetons ; les résultats comptent comme des
//     jetons d'entrée ; une recherche en erreur n'est pas facturée ;
//   - l'exécution du code qui filtre les résultats de la recherche web (web_search_20260209, « dynamic filtering ») : même page,
//     section « Code execution tool » : « Code execution is free when used with web search or web fetch. When
//     web_search_20260209 (or later) […] is included in your API request, there are no additional charges for code execution
//     tool calls beyond the standard input and output token costs » ; ses jetons sont déjà dans l'usage rendu (entrée, sortie) ;
//   - les autres lignes du même tableau (Fable, Opus 5 et 4.x, Sonnet 5 et 4.6, Haiku 4.5), ajoutées le 4.12.2026.

/** Prix publics par million de jetons (entrée, sortie), pour estimer le coût d'un passage. */
export const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  // Les autres modèles du même tableau (même page, même date) : un repli ou un réglage de modèle peut les servir.
  "claude-fable-5-2": [8, 40],
  "claude-fable-5-1": [10, 50],
  "claude-fable-5": [10, 50],
  "claude-opus-5": [5, 25],
  "claude-opus-4-8": [5, 25],
  "claude-opus-4-7": [5, 25],
  "claude-opus-4-6": [5, 25],
  "claude-sonnet-5": [2, 10],
  "claude-sonnet-4-6": [3, 15],
  "claude-haiku-4-5": [1, 5],
};

/** Lecture du cache, en part du prix d'entrée (0,1 pour les modèles absents d'ici). */
const LECTURE_CACHE: Record<string, number> = {
  "claude-opus-5-5": 0.05,
  "claude-sonnet-5-5": 0.05,
  "claude-haiku-5-5": 0.1,
  "claude-fable-5-2": 0.025,
  "claude-fable-5-1": 0.025,
};

/** Écriture dans le cache de 5 minutes, en part du prix d'entrée. */
const ECRITURE_CACHE = 1.25;

/** Une recherche web, en dollars (10 $ pour 1 000). */
export const RECHERCHE_WEB_USD = 0.01;

export type JetonsFactures = {
  /** Jetons d'entrée hors cache. */
  entree: number;
  /** Jetons écrits dans le cache. */
  cacheEcrit?: number;
  /** Jetons lus dans le cache. */
  cacheLu?: number;
  sortie: number;
  recherchesWeb?: number;
};

/** Le modèle a-t-il un tarif connu ici ? (Le nom rendu par le service peut porter un suffixe : « claude-sonnet-5-5-… ».) */
export function tarifDu(modele: string): { entree: number; sortie: number; lectureCache: number } | null {
  // La clé la plus longue d'abord : « claude-sonnet-5-5 » avant « claude-sonnet-5 ».
  const cle = Object.keys(PRICES)
    .sort((a, b) => b.length - a.length)
    .find((k) => modele === k || modele.startsWith(`${k}-`));
  if (!cle) return null;
  const [entree, sortie] = PRICES[cle];
  return { entree, sortie, lectureCache: LECTURE_CACHE[cle] ?? 0.1 };
}

/** Coût estimé en dollars d'un appel (ou d'une suite d'appels) ; null si le modèle n'a pas de tarif ici. */
export function coutEstime(modele: string, j: JetonsFactures): number | null {
  const t = tarifDu(modele);
  if (!t) return null;
  const entree = j.entree + (j.cacheEcrit ?? 0) * ECRITURE_CACHE + (j.cacheLu ?? 0) * t.lectureCache;
  return (entree * t.entree + j.sortie * t.sortie) / 1_000_000 + (j.recherchesWeb ?? 0) * RECHERCHE_WEB_USD;
}

/** Le modèle le plus cher de la table (à la sortie, puis à l'entrée) : le tarif compté pour un modèle inconnu. */
export const MODELE_LE_PLUS_CHER = Object.entries(PRICES).sort(([, a], [, b]) => b[1] - a[1] || b[0] - a[0])[0][0];

/**
 * Le coût estimé, jamais infini : un modèle absent de la table (un nom nouveau rendu par le service) est compté au tarif le
 * plus cher de la table, et c'est dit (inconnu: true) pour que l'appelant le journalise.
 */
export function coutBorne(modele: string, j: JetonsFactures): { usd: number; inconnu: boolean } {
  const connu = coutEstime(modele, j);
  if (connu !== null) return { usd: connu, inconnu: false };
  return { usd: coutEstime(MODELE_LE_PLUS_CHER, j)!, inconnu: true };
}
