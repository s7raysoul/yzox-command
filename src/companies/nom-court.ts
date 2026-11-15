// Nom court d'une entreprise (« Chauffage », « Carrelage ») : celui de la fiche (companies.short_name), sinon une déduction
// simple du nom, sinon le nom. Module pur, lu côté serveur et côté navigateur.

/** Mots qui ne nomment pas le métier : sigle de tête, liaisons, formes juridiques, mots génériques. */
const MOTS_VIDES = new Set(["et", "&", "de", "du", "des", "la", "le", "les", "sa", "sàrl", "sarl", "ag", "gmbh", "concept", "groupe", "entreprise", "société", "societe"]);

/** Sigle en tête du nom : 2 à 4 capitales (« FS », « MS », « APS »), sans minuscule. */
const SIGLE = /^[A-ZÀ-Ý]{2,4}$/;

/**
 * Premier mot qui nomme le métier : « FS Chauffage et Sanitaire » donne « Chauffage », « APS Concept Carrelage » donne
 * « Carrelage », « Uniform » reste « Uniform ». null si le nom n'en a aucun.
 */
function deduire(name: string): string | null {
  const mots = name.trim().split(/\s+/).filter(Boolean);
  const premier = mots.findIndex((mot, i) => !(i === 0 && mots.length > 1 && SIGLE.test(mot)) && !MOTS_VIDES.has(mot.toLowerCase()));
  return premier === -1 ? null : mots[premier];
}

/** Nom court affiché : le short_name s'il existe, sinon une déduction simple du nom, sinon le nom. */
export function nomCourt(c: { name: string; short_name?: string | null }): string {
  const court = c.short_name?.trim();
  if (court) return court;
  return deduire(c.name) ?? c.name.trim();
}
