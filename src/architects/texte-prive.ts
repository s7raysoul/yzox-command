// Le filtre « texte privé » (relecture du 4.12.2026), partagé par le dossier de la recherche complète (dossier.ts) et la
// lecture de la Feuille officielle suisse du commerce (fosc.ts). Module pur, sans Next.

// ——— L'origine et le domicile d'une personne, dans un texte libre (quatrième relecture) ———
// « Exemplo Jean, de Bulle, à Pully », « Jean Exemplo (de Lausanne, à Pully) », « Hans Probe von Zürich in Bern », « von Zürich,
// Basel, und Luzern, in Bern », « mit Wohnsitz in Bern », « domiciliée à Pully », « domiciliato a Lugano ». Les prépositions
// sont en minuscules (« De Testaz » est un nom) ; une origine n'est retirée que suivie d'un domicile (« Bureau de Bulle » reste).

/** Un nom de lieu : des mots à majuscule, reliés par « sur », « sous », « en », « am »…, et un sigle de canton facultatif. */
const LIEU = String.raw`\p{Lu}[\p{L}'’.\-]*(?:[\s-]+(?:(?:sur|sous|en|le|la|les|lès|am|an|im|bei|ob|St\.)[\s-]+)?\p{Lu}[\p{L}'’.\-]*)*(?:\s\(?\p{Lu}{2}\)?(?![\p{L}]))?`;
/** Une ou plusieurs communes d'origine (« Zürich, Basel und Luzern », « Bulle et Gruyères »). */
const LIEUX = String.raw`${LIEU}(?:(?:\s*,\s*(?:(?:et|und|e|and)\s+)?|\s+(?:et|und|e|and)\s+)${LIEU})*`;
const ORIGINE = String.raw`(?<![\p{L}])(?:de|du|des|von|vom|da|di|dal|del|della|dei|d['’]\s?)\s*${LIEUX}`;
const DOMICILE = String.raw`(?:à|a|au|aux|in|nun in|neu in|jetzt in)\s+${LIEU}`;
/** L'origine suivie du domicile, avec la virgule ou la parenthèse qui les entoure. */
export const ORIGINE_ET_DOMICILE = new RegExp(String.raw`\s*[,(]?\s*${ORIGINE}\s*,?\s*${DOMICILE}\s*\)?`, "gu");
/** Le domicile dit par son mot (« mit Wohnsitz in Bern », « domiciliée à Pully », « wohnhaft in Thun », « domiciliato a Lugano »). */
export const DOMICILE_DIT = new RegExp(
  String.raw`\s*[,(]?\s*(?:mit\s+Wohnsitz\s+in|Wohnsitz\s+in|wohnhaft\s+in|domicili[ée]e?s?\s+(?:à|a|au|aux|en)|domiciliat[oaie]\s+(?:a|in)|residente\s+a)\s+${LIEU}\s*\)?`,
  "giu",
);

/** Le texte sans l'origine ni le domicile d'une personne (ponctuation recollée) ; le reste est gardé tel quel. */
export function sansOrigineNiDomicile(t: string): string {
  return t
    .replace(ORIGINE_ET_DOMICILE, "")
    .replace(DOMICILE_DIT, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s*,\s*(?=[,.;)]|$)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Un texte PRIVÉ (relecture du 4.12.2026) : une date de naissance (« né le », « née en », une date complète), un numéro postal
 * suivi d'une localité, un numéro de téléphone, un e-mail, « domicil… », « originaire », « ressortissant » (et leurs équivalents
 * allemands), une adresse de rue, l'origine suivie du domicile (« de Bulle, à Pully », « von Zürich in Bern ») ou le domicile
 * dit par son mot (« mit Wohnsitz in Bern »). Un texte libre du dossier en est d'abord nettoyé (sansOrigineNiDomicile) ; s'il
 * en reste, il est écarté.
 */
const PRIVE: RegExp[] = [
  /\bn[ée]e?\s+(?:le|en)\b/i,
  /\bgeboren\b/i,
  /(?<!\d)\d{1,2}\s*[./]\s*\d{1,2}\s*[./]\s*(?:19|20)\d{2}(?!\d)/,
  // Pas des parts (« mit 2000 Stammanteilen », « 1000 Namenaktien ») : un numéro postal est suivi d'une localité.
  /(?<![\d'’]|CHF\s?|Fr\.\s?)[1-9]\d{3}\s+(?!Stamm|Aktie|Namen|Inhaber|Anteil|Partizipation|Quot|Azion)[A-ZÀ-Ü][a-zà-ü][A-Za-zÀ-ü-]+/,
  /(?:\+|00)\s*41[\s\d.()-]{8,}|(?<!\d)0\d{2}[\s./-]?\d{3}[\s./-]?\d{2}[\s./-]?\d{2}(?!\d)/,
  /@/,
  /domicil|originaire|ressortissant|heimat|wohnhaft|wohnort|wohnsitz|b[uü]rgerort|staatsangeh/i,
  /\b(?:rue|route|rte|chemin|ch\.|avenue|av\.|place|impasse|quai|boulevard|bd|all[ée]e|sentier)\b[^,;]{1,40}\d/i,
  /\b[a-zäöü]+(?:strasse|str\.|weg|gasse|platz)\s*\d/i,
];
export function textePrive(t: string | null | undefined): boolean {
  if (!t) return false;
  ORIGINE_ET_DOMICILE.lastIndex = 0;
  DOMICILE_DIT.lastIndex = 0;
  return PRIVE.some((re) => re.test(t)) || new RegExp(ORIGINE_ET_DOMICILE.source, "u").test(t) || new RegExp(DOMICILE_DIT.source, "iu").test(t);
}

