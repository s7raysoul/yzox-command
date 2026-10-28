import { queryArcgis } from "./arcgis";
import { isoDate } from "./http";
import type { Collector } from "./types";

// Données ouvertes SITG (licence libre, mention « Données SITG » obligatoire).
const LAYER = "https://vector.sitg.ge.ch/arcgis/rest/services/SIT_AUTOR_DOSSIER/FeatureServer/0";

type Attributes = {
  ID_DOSSIER: string; // "APA 348728/1"
  TYPE_DOSSIER: string | null;
  NOM_DOSSIER: string | null;
  STATUT: string | null;
  DATE_DEPOT: number | null; // epoch ms
  DESCRIPTION: string | null;
  LIEN_SAD: string | null;
};

export const geSitg: Collector = {
  source: "ge_sitg",

  async collect({ since, log }) {
    const features = await queryArcgis<Attributes>(LAYER, {
      where: `DATE_DEPOT >= date '${isoDate(since)}'`,
      outFields: "ID_DOSSIER,TYPE_DOSSIER,NOM_DOSSIER,STATUT,DATE_DEPOT,DESCRIPTION,LIEN_SAD",
    });
    log(`${features.length} dossiers déposés depuis le ${isoDate(since)}`);

    return features.map(({ attributes: a, geometry }) => ({
      source: "ge_sitg" as const,
      source_ref: a.ID_DOSSIER,
      kind: "enquete",
      canton: "GE",
      nature: a.NOM_DOSSIER,
      description: a.DESCRIPTION,
      lv95_east: geometry?.x ?? null,
      lv95_north: geometry?.y ?? null,
      published_on: a.DATE_DEPOT ? isoDate(new Date(a.DATE_DEPOT)) : null,
      official_url: a.LIEN_SAD,
      raw: a,
    }));
  },
};
