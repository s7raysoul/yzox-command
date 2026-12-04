// Formes juridiques retirées de la clé ; les plus longues d'abord (« s a r l » avant « s a », « et cie » avant « cie »).
const LEGAL_FORMS = /(?<= )(?:s a r l|s a|et cie|sarl|sa|gmbh|ag|sagl|snc|cie|ltd)(?= )/g;

// Texte ajouté à la fin du champ dans certains avis neuchâtelois.
const AVIS_SUFFIX = /\s*Demande de permis de construire.*$/i;

// Valeurs qui ne désignent aucun bureau.
const NOT_A_NAME = /^(?:l[ea]s?\s+)?requ[ée]rante?s?$|^idem$/i;

// Segment qui commence l'adresse : numéro, rue, case postale ou rue alémanique.
const ADDRESS_SEGMENT =
  /\d|^(?:rue|route|rte|chemin|ch\.|avenue|av\.|place|pl\.|quai|boulevard|bd|impasse|all[ée]e|sentier|passage|faubourg|fbg|grand-rue|ruelle|promenade|esplanade|case postale|cp|zi)\b|(?:strasse|str\.|weg|gasse|platz)\b/i;

/** Minuscules, sans accents ni ponctuation, « & » en « et », espaces simples. */
export function plain(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " et ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function withoutLegalForms(text: string) {
  return ` ${text} `.replace(LEGAL_FORMS, " ").replace(/\s+/g, " ").trim();
}

function hasLegalForm(segment: string) {
  const text = plain(segment);
  return text !== "" && withoutLegalForms(text) !== text;
}

/**
 * Clé d'un bureau : « Collectiflabo Architectes Sàrl » → « collectiflabo architectes ».
 * null quand il ne reste presque rien (« SA ») ou que la valeur ne désigne personne (« la requérante »).
 */
export function architectNameKey(name: string) {
  if (NOT_A_NAME.test(name.trim())) return null;
  const key = withoutLegalForms(plain(name));
  return key.length >= 3 ? key : null;
}

/** Retire « c/o », « p.a. », « Monsieur »… devant un nom. */
function cleanName(segment: string) {
  return segment.replace(/^(?:c\/o|p\.\s?a\.|monsieur|madame|m\.|mme)\s+/i, "").trim();
}

/** Le segment du bureau (celui qui porte une forme juridique), sinon le premier. */
function firmSegment(segments: string[]) {
  return cleanName(segments.find(hasLegalForm) ?? segments[0]);
}

/**
 * Sépare le nom du bureau et son adresse.
 * - Fribourg : nom dans `architect` (parfois « Bureau SA, Personne »), adresse dans `architect_contact`.
 * - Neuchâtel : tout dans `architect`, « Personne Bureau SA, Rue 1, 2000 Ville », parfois suivi d'un reste de l'avis.
 * Les noms de personnes placés à côté du bureau ne sont pas conservés (données personnelles minimales).
 */
export function splitArchitect(architect: string | null, contact: string | null) {
  const text = (architect ?? "").replace(AVIS_SUFFIX, "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const segments = text.split(/\s*[,;]\s+|\s+;\s*/).filter(Boolean);
  const knownAddress = contact?.replace(/\s+/g, " ").trim();
  if (knownAddress) return { name: firmSegment(segments), address: knownAddress };

  const start = segments.findIndex((s, i) => i > 0 && ADDRESS_SEGMENT.test(s));
  if (start > 0) return { name: firmSegment(segments.slice(0, start)), address: segments.slice(start).join(", ") };
  if (segments.length > 1) return { name: cleanName(segments[0]), address: segments.slice(1).join(", ") };
  return { name: cleanName(text), address: null };
}

/** Texte de recherche comparable à `name_key` (« Müller SA » → « muller »). */
export function searchKey(text: string) {
  return withoutLegalForms(plain(text));
}

/** Localité d'une adresse : « Rue d'Yverdon 8, CP 83, 1530 Payerne » → « Payerne ». */
export function localityOf(address: string | null) {
  const last = address?.split(/\s*,\s*/).pop()?.trim();
  if (!last) return null;
  return last.match(/^(?:CH-)?\d{4}\s+(.+)$/i)?.[1] ?? last;
}
