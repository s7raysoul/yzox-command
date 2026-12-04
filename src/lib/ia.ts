// Les phrases de l'IA pour le patron (module pur), sans jargon, chacune à un seul endroit : sans sa clé, partout où une tâche ou
// un geste en a besoin ; sans la recherche sur le web (la recherche des e-mails des architectes). La clé elle-même vit sur
// Netlify (ANTHROPIC_API_KEY), jamais dans le code.

export const IA_PAS_BRANCHEE = "L'IA n'est pas branchée : sa clé se règle sur Netlify.";


/** La recherche sur le web de l'IA n'est pas ouverte dans son compte (le service la refuse). */
export const RECHERCHE_WEB_PAS_ACTIVEE = "La recherche sur le web n'est pas activée pour l'IA : elle se règle dans le compte de l'IA.";
/** L'outil de lecture de page (web fetch) refusé par le compte du service d'IA (v4.13). */
export const LECTURE_DE_PAGE_PAS_ACTIVEE = "La lecture de pages web n'est pas activée pour l'IA : elle se règle dans le compte de l'IA.";
