import type { queryArcgis } from "./arcgis";
import { swissDateToIso } from "./http";
import type { Collector, ProjectRecord } from "./types";
import { lireLaCoucheVd, type VdFeature, type VdAttributes } from "./vd-wms";

// Le lien d'avis de la couche (actis.vd.ch) est hors ligne : on renvoie vers la consultation CAMAC.
const CONSULTATION_URL = "https://prestations.vd.ch/pub/actiscamac/101091";

/** Les champs lus, et gardés tels quels dans `raw` (dans cet ordre), quel que soit le chemin. */
const CHAMPS = ["NO_CAMAC", "NO_FAO", "DATE_ENQUETE", "NATURE", "DESCRIPTION", "ETAT"] as const;
type Attributes = Pick<VdAttributes, (typeof CHAMPS)[number]>;

/** Plafond d'objets demandé au service de carte : environ 380 enquêtes en cours le 3.12.2026. */
export const ENQUETES_MAX = 1500;

/** La phrase du passage lu par le secours, montrée dans les Réglages (« Collecte des chantiers »). */
export const PHRASE_DU_SECOURS_VD =
  "lu par le service de carte de l'État de Vaud, parce que son adresse habituelle est en panne. Les avis sont les mêmes ; l'adresse habituelle est réessayée à chaque collecte.";

/** Le projet tiré d'un objet de la couche (le même, que l'objet vienne de l'adresse habituelle ou du service de carte). */
export function projetVaudois({ attributes, geometry }: VdFeature<Attributes>): ProjectRecord {
  const a: Attributes = Object.fromEntries(CHAMPS.map((c) => [c, attributes[c]])) as Attributes;
  const [start, end] = (a.DATE_ENQUETE ?? "").split(" au ").map(swissDateToIso);
  return {
    source: "vd_camac",
    source_ref: String(a.NO_CAMAC),
    kind: "enquete",
    canton: "VD",
    nature: a.NATURE,
    description: a.DESCRIPTION,
    lv95_east: geometry?.x ?? null,
    lv95_north: geometry?.y ?? null,
    published_on: start ?? null,
    inquiry_start: start ?? null,
    inquiry_end: end ?? null,
    official_url: CONSULTATION_URL,
    raw: a,
  };
}

export const vdCamac: Collector = {
  source: "vd_camac",

  // Toutes les enquêtes en cours sont relues à chaque passage (quelques centaines) : pas besoin de « since ». Adresse
  // habituelle d'abord (une requête) ; en panne, le service de carte (une requête) : src/collectors/vd-wms.ts.
  async collect({ log, secours }) {
    return collecteVaudoise(log, secours);
  },
};

const EN_COURS = "Enquête publique en cours";

type Lectures = { lireRest?: typeof queryArcgis; lireWms?: (url: string) => Promise<string>; pause?: () => Promise<unknown> };

/** La collecte vaudoise. `lectures` : les lectures chez l'État, remplacées par les tests. */
export async function collecteVaudoise(log: (m: string) => void, secours?: (phrase: string) => void, lectures: Lectures = {}) {
  const lue = await lireLaCoucheVd(`ETAT = '${EN_COURS}'`, CHAMPS, { max: ENQUETES_MAX, ...lectures });
  // Le filtre du service de carte (LAYERDEFS) est propre à ArcGIS : s'il était un jour ignoré, des dossiers d'autres statuts
  // arriveraient. Ils ne sont jamais enregistrés comme des enquêtes en cours : erreur claire, rien d'enregistré.
  const autres = lue.features.filter((f) => f.attributes.ETAT !== EN_COURS).length;
  if (autres > 0) {
    throw new Error(`Couche vaudoise : ${autres === 1 ? "1 dossier qui n'est pas" : `${autres} dossiers qui ne sont pas`} en enquête publique ; le filtre n'a pas été appliqué, rien n'est enregistré.`);
  }
  // Vaud compte toujours des centaines d'enquêtes en cours. Une réponse vide du service de carte (filtre devenu invalide,
  // couche qui ne s'affiche plus à cette échelle) ne doit pas passer pour une collecte réussie « sans nouveauté » : la panne
  // resterait invisible. Par l'adresse habituelle, un filtre invalide donne déjà une erreur.
  if (lue.chemin === "wms" && lue.features.length === 0) {
    throw new Error("Service de carte vaudois : aucune enquête en cours dans la réponse, ce qui n'arrive jamais ; réponse suspecte, rien n'est enregistré.");
  }
  if (lue.chemin === "wms") {
    log(`adresse habituelle en panne (${lue.panne}) : lu par le service de carte`);
    secours?.(PHRASE_DU_SECOURS_VD);
  }
  log(`${lue.features.length} enquêtes en cours`);
  return lue.features.map(projetVaudois);
}
