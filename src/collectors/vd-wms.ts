import { queryArcgis } from "./arcgis";
import { TempsEcoule, fetchText, sleep } from "./http";

// La couche vaudoise des demandes de permis (données CAMAC) se lit de deux façons :
//   1. l'adresse habituelle, le service REST de l'État (VD_CAMAC_LAYER, queryArcgis) ;
//   2. en secours, le service de carte officiel (WMS) de la même couche, quand l'adresse habituelle ne répond pas : panne
//      du 1.12.2026 (« HTTP 404 sur www.ogc.vd.ch »). L'État de Vaud l'a permis par écrit au patron le 3.12.2026 : « problème
//      de serveur, le WMS peut être utilisé sans autre » (docs/sources.md).
// Les deux chemins rendent les mêmes objets (mêmes champs, même point LV95) : la collecte et le suivi des décisions n'ont
// pas à savoir lequel a répondu, sauf pour le dire.

/** Couche quotidienne des demandes de permis (données CAMAC, diffusées par l'État de Vaud), relue aussi pour les décisions. */
export const VD_CAMAC_LAYER = "https://www.ogc.vd.ch/public/rest/services/OGC/wmsVD/MapServer/537";
/** Service de carte officiel (WMS 1.3.0) de la même couche. */
export const VD_WMS = "https://www.ogc.vd.ch/public/services/OGC/wmsVD/MapServer/WMSServer";
export const VD_WMS_COUCHE = "vd.demande_permis_construire";

/** Emprise du canton en LV95 (EPSG:2056), telle que la donne le service (GetCapabilities du 3.12.2026). */
const CANTON = "2495125,1116025,2585400,1202785";

/** Attributs de la couche, sous les noms du service REST (le WMS les donne sous leurs titres : CHAMPS_DU_WMS). */
export type VdAttributes = {
  NO_CAMAC: number;
  NO_FAO: string | null;
  DATE_ENQUETE: string | null; // "Du 28.10.2026 au 26.11.2026"
  NATURE: string | null;
  DESCRIPTION: string | null;
  DECISION_COMMUNALE: string | null;
  DATE_DECISION: string | null; // "17.04.2025", parfois suivi de l'heure
  ETAT: string | null;
};

export type VdFeature<A> = { attributes: A; geometry?: { x: number; y: number } };

// Titre d'un champ dans la réponse du WMS → son nom dans le service REST. Les autres champs (OBJECTID, lien de l'avis) ne
// sont pas gardés : l'ancien collecteur ne les demandait pas.
const CHAMPS_DU_WMS: Record<string, keyof VdAttributes> = {
  "N° CAMAC": "NO_CAMAC",
  "N° FAO": "NO_FAO",
  "Date enquête": "DATE_ENQUETE",
  Nature: "NATURE",
  Description: "DESCRIPTION",
  "Décision communale": "DECISION_COMMUNALE",
  "Date décision": "DATE_DECISION",
  "Statut demande": "ETAT",
};

/** Une réponse du WMS qui ne ressemble plus à celle que le collecteur sait lire : le message dit où regarder. */
export class ReponseWmsChangee extends Error {
  constructor(quoi: string) {
    super(`La réponse du service de carte vaudois a changé de forme : ${quoi}. Le collecteur est à revoir (src/collectors/vd-wms.ts).`);
    this.name = "ReponseWmsChangee";
  }
}

const cdata = (s: string) => {
  const m = s.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return (m ? m[1] : s).trim();
};

/**
 * Lit une réponse GetFeatureInfo au format `application/vnd.esri.wms_raw_xml` : un objet par <FeatureInfo>, ses champs sous
 * les noms du service REST, et son point (LV95). « Null » et le vide valent null.
 * Chaque objet doit porter tous les champs lus (même vides) et, sauf `point: false`, son point : le WMS nomme les champs par
 * leurs titres d'affichage, plus fragiles que les noms du service REST. Un titre renommé ou un point écrit autrement ne doit
 * jamais effacer en silence les dates ou la position des projets déjà en base : la réponse est refusée, rien n'est enregistré.
 */
export function lireReponseWms(xml: string, { point: exigerLePoint = true }: { point?: boolean } = {}): VdFeature<VdAttributes>[] {
  if (/<ServiceException/i.test(xml)) {
    const message = xml.match(/<ServiceException(?!Report)[^>]*>([\s\S]*?)<\/ServiceException>/i)?.[1];
    throw new Error(`Service de carte vaudois : ${message ? cdata(message).replace(/\s+/g, " ") : "erreur sans message"}`);
  }
  if (!/<esri_wms:FeatureInfoResponse\b/.test(xml)) throw new ReponseWmsChangee("pas de FeatureInfoResponse");

  const objets: VdFeature<VdAttributes>[] = [];
  for (const bloc of xml.split(/<esri_wms:FeatureInfo>/).slice(1)) {
    const valeurs: Record<string, string | null> = {};
    for (const m of bloc.matchAll(/<esri_wms:FieldName>([\s\S]*?)<\/esri_wms:FieldName>\s*<esri_wms:FieldValue>([\s\S]*?)<\/esri_wms:FieldValue>/g)) {
      const nom = CHAMPS_DU_WMS[cdata(m[1])];
      if (!nom) continue;
      const valeur = cdata(m[2]);
      valeurs[nom] = valeur === "" || valeur === "Null" ? null : valeur;
    }
    const camac = valeurs.NO_CAMAC;
    if (!camac || !/^\d+$/.test(camac)) throw new ReponseWmsChangee("un objet sans n° CAMAC lisible");
    const manquant = Object.entries(CHAMPS_DU_WMS).find(([, nom]) => !(nom in valeurs))?.[0];
    if (manquant) throw new ReponseWmsChangee(`l'objet ${camac} n'a plus le champ « ${manquant} »`);
    const point = bloc.match(/<esri_wms:Point>\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*<\/esri_wms:Point>/);
    if (!point && exigerLePoint) throw new ReponseWmsChangee(`l'objet ${camac} n'a pas de point lisible`);
    objets.push({
      attributes: {
        NO_CAMAC: Number(camac),
        NO_FAO: valeurs.NO_FAO ?? null,
        DATE_ENQUETE: valeurs.DATE_ENQUETE ?? null,
        NATURE: valeurs.NATURE ?? null,
        DESCRIPTION: valeurs.DESCRIPTION ?? null,
        DECISION_COMMUNALE: valeurs.DECISION_COMMUNALE ?? null,
        DATE_DECISION: valeurs.DATE_DECISION ?? null,
        ETAT: valeurs.ETAT ?? null,
      },
      ...(point ? { geometry: { x: Number(point[1]), y: Number(point[2]) } } : {}),
    });
  }
  return objets;
}

/**
 * L'adresse d'une requête GetFeatureInfo sur tout le canton, filtrée par `where` (filtre propre à ArcGIS, LAYERDEFS, sur les
 * noms du service REST). Image de 3 × 3 pixels sur l'emprise du canton, interrogée en son centre : la tolérance du service
 * (quelques pixels de 30 km) couvre tout le canton, et le filtre ne garde que les objets voulus. `max` : FEATURE_COUNT.
 */
export function adresseWms(where: string, max: number) {
  const params = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.3.0",
    REQUEST: "GetFeatureInfo",
    LAYERS: VD_WMS_COUCHE,
    QUERY_LAYERS: VD_WMS_COUCHE,
    STYLES: "",
    CRS: "EPSG:2056",
    BBOX: CANTON,
    WIDTH: "3",
    HEIGHT: "3",
    I: "1",
    J: "1",
    FEATURE_COUNT: String(max),
    INFO_FORMAT: "application/vnd.esri.wms_raw_xml",
    LAYERDEFS: JSON.stringify({ [VD_WMS_COUCHE]: where }),
  });
  return `${VD_WMS}?${params}`;
}

/**
 * Les objets de la couche qui répondent à `where`, lus par le WMS en une requête. `max` : le plafond demandé au service ; une
 * réponse qui l'atteint est peut-être coupée : erreur claire plutôt qu'une liste incomplète présentée comme entière.
 */
export async function interrogerLeWms(where: string, max: number, lire: (url: string) => Promise<string> = fetchText, lecture: { point?: boolean } = {}) {
  const objets = lireReponseWms(await lire(adresseWms(where, max)), lecture);
  if (objets.length >= max) {
    throw new Error(`Service de carte vaudois : ${objets.length} objets, le plafond de ${max} est atteint ; la liste est peut-être incomplète (plafond à revoir dans src/collectors/vd-wms.ts).`);
  }
  return objets;
}

/** Pause avant le secours, après l'échec de l'adresse habituelle : jamais deux requêtes collées chez un serveur en peine. */
export const PAUSE_AVANT_SECOURS_MS = 1500;

const ADRESSE_DEJA_EN_PANNE = "en panne à la lecture précédente";

export type LectureVd<A> = {
  features: VdFeature<A>[];
  /** « rest » : l'adresse habituelle a répondu ; « wms » : le secours. */
  chemin: "rest" | "wms";
  /** Pour le secours : l'erreur de l'adresse habituelle (« HTTP 404 sur www.ogc.vd.ch »). */
  panne?: string;
};

type Secours = {
  /** Plafond d'objets pour le WMS. */
  max: number;
  /** false : le point n'est pas exigé dans la réponse du WMS (suivi des décisions, qui ne le lit pas). Par défaut, il l'est. */
  point?: boolean;
  /** Paramètres de plus pour l'adresse habituelle (returnGeometry…). */
  rest?: Record<string, string>;
  /** false : l'adresse habituelle vient d'échouer pour la même tâche, on va droit au secours (une requête de moins). */
  essayerRest?: boolean;
  lireRest?: typeof queryArcgis;
  lireWms?: (url: string) => Promise<string>;
  pause?: () => Promise<unknown>;
};

/**
 * Lit la couche par l'adresse habituelle (une requête, ou quelques-unes si la liste dépasse 1000 objets) et, si elle ne
 * répond pas (quelle que soit l'erreur, sauf le temps de la collecte écoulé), par le WMS, avec le même filtre. Si les deux
 * échouent, l'erreur dit les deux. `champs` : les champs demandés au service REST (le WMS les donne tous, ils sont triés ici).
 */
export async function lireLaCoucheVd<K extends keyof VdAttributes>(
  where: string,
  champs: readonly K[],
  { max, point = true, rest = {}, essayerRest = true, lireRest = queryArcgis, lireWms = fetchText, pause = () => sleep(PAUSE_AVANT_SECOURS_MS) }: Secours,
): Promise<LectureVd<Pick<VdAttributes, K>>> {
  try {
    if (!essayerRest) throw new Error(ADRESSE_DEJA_EN_PANNE);
    const features = await lireRest<Pick<VdAttributes, K>>(VD_CAMAC_LAYER, { where, outFields: champs.join(","), ...rest });
    return { features, chemin: "rest" };
  } catch (e) {
    if (e instanceof TempsEcoule) throw e;
    const panne = e instanceof Error ? e.message : String(e);
    if (essayerRest) await pause();
    let objets: VdFeature<VdAttributes>[];
    try {
      objets = await interrogerLeWms(where, max, lireWms, { point });
    } catch (f) {
      if (f instanceof TempsEcoule) throw f;
      throw new Error(`Adresse habituelle de l'État : ${panne} ; service de carte : ${f instanceof Error ? f.message : String(f)}`);
    }
    const features = objets.map(({ attributes, geometry }) => ({
      attributes: Object.fromEntries(champs.map((c) => [c, attributes[c]])) as Pick<VdAttributes, K>,
      ...(geometry ? { geometry } : {}),
    }));
    return { features, chemin: "wms", panne };
  }
}
