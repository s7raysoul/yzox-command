// Le filtre « texte privé » (relecture du 4.12.2026), partagé par le dossier de la recherche complète (dossier.ts) et la
// lecture de la Feuille officielle suisse du commerce (fosc.ts). Module pur, sans Next.

/**
 * Un texte PRIVÉ (relecture du 4.12.2026) : une date de naissance (« né le », « née en », une date complète), un numéro postal
 * suivi d'une localité, un numéro de téléphone, un e-mail, « domicil… », « originaire », « ressortissant » (et leurs équivalents
 * allemands), une adresse de rue. Un tel texte n'est jamais gardé dans le dossier : il est coupé à la forme du registre
 * (« , de X, à Y »), sinon écarté.
 */
const PRIVE: RegExp[] = [
  /\bn[ée]e?\s+(?:le|en)\b/i,
  /\bgeboren\b/i,
  /(?<!\d)\d{1,2}\s*[./]\s*\d{1,2}\s*[./]\s*(?:19|20)\d{2}(?!\d)/,
  // Pas des parts (« mit 2000 Stammanteilen », « 1000 Namenaktien ») : un numéro postal est suivi d'une localité.
  /(?<![\d'’]|CHF\s?|Fr\.\s?)[1-9]\d{3}\s+(?!Stamm|Aktie|Namen|Inhaber|Anteil|Partizipation|Quot|Azion)[A-ZÀ-Ü][a-zà-ü][A-Za-zÀ-ü-]+/,
  /(?:\+|00)\s*41[\s\d.()-]{8,}|(?<!\d)0\d{2}[\s./-]?\d{3}[\s./-]?\d{2}[\s./-]?\d{2}(?!\d)/,
  /@/,
  /domicil|originaire|ressortissant|heimat|wohnhaft|wohnort|b[uü]rgerort|staatsangeh/i,
  /\b(?:rue|route|rte|chemin|ch\.|avenue|av\.|place|impasse|quai|boulevard|bd|all[ée]e|sentier)\b[^,;]{1,40}\d/i,
  /\b[a-zäöü]+(?:strasse|str\.|weg|gasse|platz)\s*\d/i,
];
export function textePrive(t: string | null | undefined): boolean {
  return Boolean(t) && PRIVE.some((re) => re.test(t!));
}

