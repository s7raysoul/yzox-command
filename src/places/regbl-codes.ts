import { longDate } from "@/lib/format";

// « Le bâtiment » de la fiche du lieu (module pur) : libellés des codes du Registre fédéral des bâtiments et des logements
// (catalogue des caractères RegBL 4.3 de l'OFS). Usage interne seulement : jamais dans une lettre, un e-mail, un PDF ni
// l'espace client. Un code inconnu n'est jamais écrit brut : sa ligne est omise.

/** Bâtiment retenu au point publié (champs RegBL utiles, sans adresse ni personne) ; distance_m : du point publié, en mètres. */
export type Building = {
  egid: string;
  egrid: string | null;
  lparz: string | null;
  gkat: number | null;
  gbauj: number | null;
  gbaup: number | null;
  gastw: number | null;
  ganzwhg: number | null;
  gwaerzh1: number | null;
  genh1: number | null;
  gwaerdath1: string | null;
  gwaerzw1: number | null;
  genw1: number | null;
  gwaerdatw1: string | null;
  distance_m: number;
};

/** Époques de construction (GBAUP), quand l'année exacte manque. */
const PERIODS: Record<number, string> = {
  8011: "Construit avant 1919",
  8012: "Construit entre 1919 et 1945",
  8013: "Construit entre 1946 et 1960",
  8014: "Construit entre 1961 et 1970",
  8015: "Construit entre 1971 et 1980",
  8016: "Construit entre 1981 et 1985",
  8017: "Construit entre 1986 et 1990",
  8018: "Construit entre 1991 et 1995",
  8019: "Construit entre 1996 et 2000",
  8020: "Construit entre 2001 et 2005",
  8021: "Construit entre 2006 et 2010",
  8022: "Construit entre 2011 et 2015",
  8023: "Construit en 2016 ou après",
};

/** Générateur de chaleur du chauffage (GWAERZH1). */
const HEATERS: Record<number, string> = {
  7400: "pas de générateur de chaleur",
  7410: "pompe à chaleur",
  7411: "pompe à chaleur",
  7420: "installation solaire thermique",
  7421: "installation solaire thermique",
  7430: "chaudière",
  7431: "chaudière",
  7432: "chaudière",
  7433: "chaudière",
  7434: "chaudière à condensation",
  7435: "chaudière à condensation",
  7436: "poêle",
  7440: "couplage chaleur-force",
  7441: "couplage chaleur-force",
  7450: "électrique central",
  7451: "électrique central",
  7452: "électrique direct",
  7460: "échangeur de chaleur",
  7461: "échangeur de chaleur",
  7499: "autre générateur",
};

/** Générateur d'eau chaude (GWAERZW1). */
const WATER_HEATERS: Record<number, string> = {
  7600: "pas de production d'eau chaude",
  7610: "pompe à chaleur",
  7620: "installation solaire thermique",
  7630: "chaudière",
  7632: "chaudière",
  7634: "chaudière à condensation",
  7640: "couplage chaleur-force",
  7650: "boiler électrique",
  7651: "petit boiler",
  7660: "échangeur de chaleur",
  7699: "autre",
};

/** Source d'énergie (GENH1, GENW1), avec sa préposition. 7500, 7598 et 7599 (aucune, autre, indéterminée) sont omis. */
const ENERGIES: Record<number, string> = {
  7501: "à l'air",
  7510: "à la géothermie",
  7511: "par sonde géothermique",
  7512: "par serpentin géothermique",
  7513: "à l'eau (nappe, lac ou rivière)",
  7520: "au gaz",
  7530: "au mazout",
  7540: "au bois",
  7541: "aux bûches",
  7542: "aux granulés de bois",
  7543: "aux plaquettes de bois",
  7550: "aux rejets thermiques",
  7560: "à l'électricité",
  7570: "au soleil",
  7580: "par chauffage à distance",
  7581: "par chauffage à distance",
  7582: "par chauffage à distance",
};

const DISTRICT_HEATING = new Set([7580, 7581, 7582]);
// Générateurs dont le nom dit déjà l'énergie, ou sans énergie : la source n'est pas répétée.
const SELF_NAMED = new Set([7400, 7450, 7451, 7452, 7600, 7650, 7651]);

/** Date du registre en AAAA-MM-JJ (« 15.05.2025 » ou déjà « 2025-05-15 ») ; « - » ou illisible : null. */
export function registryDay(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

/**
 * Installation en mots : « chaudière au mazout », « pompe à chaleur à l'air » ; un échangeur raccordé à un chauffage à
 * distance devient « raccordé au chauffage à distance ». null si le générateur est inconnu.
 */
function installation(table: Record<number, string>, heater: number | null, energy: number | null): string | null {
  if (heater == null) return null;
  const isExchanger = heater === 7460 || heater === 7461 || heater === 7660;
  if (isExchanger && energy != null && DISTRICT_HEATING.has(energy)) return "raccordé au chauffage à distance";
  const name = table[heater];
  if (!name) return null;
  const source = energy != null && !SELF_NAMED.has(heater) ? ENERGIES[energy] : undefined;
  return source ? `${name} ${source}` : name;
}

function heatingWords(b: Building) {
  return installation(HEATERS, b.gwaerzh1, b.genh1);
}

function waterWords(b: Building) {
  return installation(WATER_HEATERS, b.gwaerzw1, b.genw1);
}

function builtLine(b: Building) {
  if (b.gbauj != null && b.gbauj > 0) return `Construit en ${b.gbauj}`;
  return b.gbaup != null ? (PERIODS[b.gbaup] ?? null) : null;
}

/** « 2 niveaux, 4 logements » ; « 1 niveau », « 1 logement », « aucun logement » ; une partie absente est omise. */
function sizeLine(b: Building) {
  const parts: string[] = [];
  if (b.gastw != null && b.gastw > 0) parts.push(`${b.gastw} ${b.gastw > 1 ? "niveaux" : "niveau"}`);
  if (b.ganzwhg != null && b.ganzwhg >= 0) parts.push(b.ganzwhg === 0 ? "aucun logement" : `${b.ganzwhg} ${b.ganzwhg > 1 ? "logements" : "logement"}`);
  return parts.join(", ") || null;
}

/** Lignes de « Le bâtiment », dans cet ordre ; une ligne sans donnée est omise. */
export function buildingLines(b: Building): string[] {
  const lines: string[] = [];
  const built = builtLine(b);
  if (built) lines.push(built);
  const size = sizeLine(b);
  if (size) lines.push(size);
  const heating = heatingWords(b);
  if (heating) {
    // Date de mise à jour de l'information dans le registre, toujours avec l'année.
    const day = longDate(registryDay(b.gwaerdath1));
    lines.push(`Chauffage : ${heating}${day ? `, renseigné le ${day}` : ""}`);
  }
  const water = waterWords(b);
  if (water) lines.push(`Eau chaude : ${water}`);
  return lines;
}

/** Version courte, deux phrases, pour le haut de la fiche au téléphone : « Construit en 1871, 2 niveaux, 4 logements. Chauffage : chaudière au mazout. » */
export function buildingSummary(b: Building): string | null {
  const first = [builtLine(b), sizeLine(b)].filter(Boolean).join(", ");
  const heating = heatingWords(b);
  const sentences = [first ? `${first}.` : null, heating ? `Chauffage : ${heating}.` : null].filter(Boolean);
  return sentences.length ? sentences.join(" ") : null;
}

/** « Registre fédéral des bâtiments et des logements (OFS), EGID 780878. » */
export function buildingSource(b: Building): string {
  return `Registre fédéral des bâtiments et des logements (OFS), EGID ${b.egid}.`;
}
