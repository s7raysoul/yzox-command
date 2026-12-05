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

/** L'origine et le domicile dits ensemble (« de et à Bulle », « von und in Sankt Gallen », « da e a Lugano »). */
const ORIGINE_ET_DOMICILE_ENSEMBLE = new RegExp(String.raw`(?<![\p{L}])(?:de et à|de et a|d['’]origine et domicili[ée]e? à|von und in|da e a|di e a)\s+${LIEU}`, "iu");
/** La forme du registre : une origine suivie d'un domicile, APRÈS une virgule ou une parenthèse (« , de Bulle, à Pully »). */
const ORIGINE_DU_REGISTRE = new RegExp(String.raw`[,(]\s*${ORIGINE}\s*,?\s*${DOMICILE}`, "u");
/** Un domicile dit seul après la virgule du registre (« Exemplo Jean, à Pully, associé » : pas une préposition de lieu libre). */
const MOTS_DE_PERSONNE =
  /domicil|wohnhaft|wohnsitz|wohnort|resident|originaire|ressortissant|staatsangeh|cittadin|nationalit|attinente|heimatort|heimat|b[uü]rgerort/i;
/** Une nationalité après une virgule (« , Français », « , française », « , de nationalité italienne »). */
const NATIONALITE_APRES_VIRGULE = new RegExp(
  String.raw`,\s*(?:de nationalité\s+)?(?:fran[çc]aise?|suisses?|allemande?|italienne?|portugaise?|espagnole?|belges?|autrichienne?|britannique|am[ée]ricaine?|kosovare?|serbe|croate|turque?|marocaine?|tunisienne?|alg[ée]rienne?|br[ée]silienne?|polonaise?|roumaine?|albanaise?|bosniaque|macédonienne?|érythr[ée]enne?|syrienne?|chinoise?|russe|ukrainienne?|deutsche[rn]?|schweizer(?:in)?|italienische[rn]?|franz[öo]sische[rn]?|[öo]sterreichische[rn]?|portugiesische[rn]?|spanische[rn]?|italian[oa]|svizzer[oa]|tedesc[oa]|frances[ei])(?![\p{L}])`,
  "iu",
);
/** Une naissance ou un âge (« né le », « née à », « geb. », « geboren », « nato il », « Jahrgang », « âgé de 51 ans »). */
const NAISSANCE = /(?<![\p{L}])(?:n[ée]e?\s+(?:le|en|à|a)(?![\p{L}])|geb\.|geboren|nat[oa]\s+(?:il|a|nel)(?![\p{L}])|jahrgang|[âa]g[ée]e?\s+de\s+\d)/iu;
/** Une année seule entre parenthèses après un nom (« Exemplo Jean (1975) »). */
const ANNEE_APRES_UN_NOM = /\p{Lu}[\p{L}'’-]+\s*\(\s*(?:19|20)\d{2}\s*\)/u;

/** Le nom de famille d'une personne connue du dossier, suivi dans la même ligne d'une virgule ou d'une parenthèse. */
function nomSuiviDuRegistre(t: string, noms: readonly string[]): boolean {
  return noms.some((n) => {
    const i = t.search(new RegExp(String.raw`(?<![\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\p{L}])`, "u"));
    return i >= 0 && /[,(]/.test(t.slice(i + n.length));
  });
}

/**
 * Une MARQUE DE PERSONNE dans un texte libre du dossier (cinquième relecture) : le texte entier est jugé, et une ligne marquée
 * est écartée en entier (jamais nettoyée ni coupée). Marques : tout ce que dit textePrive ; l'origine et le domicile dans la
 * forme du registre (après une virgule ou une parenthèse) ou dits ensemble (« de et à Bulle ») ; un mot de domicile, d'origine
 * ou de nationalité ; une nationalité après une virgule ; une naissance ou un âge ; une année entre parenthèses après un nom
 * (sauf demande contraire : un titre de réalisation) ; le nom de famille d'une personne connue du dossier suivi d'une virgule ou
 * d'une parenthèse. « de X à Y » seul (« Rénovation de la cure de Bulle à Fribourg ») n'est PAS une marque.
 */
export function marqueDePersonne(
  t: string,
  noms: readonly string[] = [],
  { anneeApresUnNom = true }: { anneeApresUnNom?: boolean | "suivie-d-une-virgule" } = {},
): boolean {
  return (
    textePrive(t) ||
    ORIGINE_ET_DOMICILE_ENSEMBLE.test(t) ||
    MOTS_DE_PERSONNE.test(t) ||
    NATIONALITE_APRES_VIRGULE.test(t) ||
    NAISSANCE.test(t) ||
    (anneeApresUnNom === true && ANNEE_APRES_UN_NOM.test(t)) ||
    // Un titre de réalisation (« Villa Exemplo (2019) ») : seulement la forme du registre, l'année suivie d'une virgule.
    (anneeApresUnNom === "suivie-d-une-virgule" && new RegExp(`${ANNEE_APRES_UN_NOM.source}\\s*,`, "u").test(t)) ||
    nomSuiviDuRegistre(t, noms)
  );
}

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
  // L'origine suivie du domicile ne compte que dans la forme du registre (après une virgule ou une parenthèse) : « la cure de
  // Bulle à Fribourg » n'est pas privé.
  return PRIVE.some((re) => re.test(t)) || ORIGINE_DU_REGISTRE.test(t) || new RegExp(DOMICILE_DIT.source, "iu").test(t);
}

