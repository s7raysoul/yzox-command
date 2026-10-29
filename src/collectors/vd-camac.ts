import { queryArcgis } from "./arcgis";
import { swissDateToIso } from "./http";
import type { Collector } from "./types";

// Couche quotidienne des demandes de permis (données CAMAC, diffusées par l'État de Vaud), relue aussi pour les décisions.
export const VD_CAMAC_LAYER = "https://www.ogc.vd.ch/public/rest/services/OGC/wmsVD/MapServer/537";
// Le lien d'avis de la couche (actis.vd.ch) est hors ligne : on renvoie vers la consultation CAMAC.
const CONSULTATION_URL = "https://prestations.vd.ch/pub/actiscamac/101091";

type Attributes = {
  NO_CAMAC: number;
  NO_FAO: string | null;
  DATE_ENQUETE: string | null; // "Du 28.10.2026 au 26.11.2026"
  NATURE: string | null;
  DESCRIPTION: string | null;
  ETAT: string | null;
};

export const vdCamac: Collector = {
  source: "vd_camac",

  // Toutes les enquêtes en cours sont relues à chaque passage (quelques centaines) : pas besoin de « since ».
  async collect({ log }) {
    const features = await queryArcgis<Attributes>(VD_CAMAC_LAYER, {
      where: "ETAT = 'Enquête publique en cours'",
      outFields: "NO_CAMAC,NO_FAO,DATE_ENQUETE,NATURE,DESCRIPTION,ETAT",
    });
    log(`${features.length} enquêtes en cours`);

    return features.map(({ attributes: a, geometry }) => {
      const [start, end] = (a.DATE_ENQUETE ?? "").split(" au ").map(swissDateToIso);
      return {
        source: "vd_camac" as const,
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
    });
  },
};
