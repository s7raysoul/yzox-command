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
    const lue = await lireLaCoucheVd("ETAT = 'Enquête publique en cours'", CHAMPS, { max: ENQUETES_MAX });
    if (lue.chemin === "wms") {
      log(`adresse habituelle en panne (${lue.panne}) : lu par le service de carte`);
      secours?.(PHRASE_DU_SECOURS_VD);
    }
    log(`${lue.features.length} enquêtes en cours`);
    return lue.features.map(projetVaudois);
  },
};
