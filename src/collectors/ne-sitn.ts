import { XMLParser } from "fast-xml-parser";
import { fetchText } from "./http";
import type { Collector } from "./types";

// WFS public du SITN (fair use : 20 requêtes/min, mention « © SITN »).
// Un seul appel par passage : toutes les enquêtes en cours (~150).
const WFS_URL =
  "https://sitn.ne.ch/services/wms?MAP=services&SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature" +
  "&TYPENAMES=at034_autorisation_construire_pendant&COUNT=1000";

type Feature = {
  cadastre?: string;
  instance_id?: string | number;
  demande_permis?: string;
  type_construction?: string;
  description_ouvrage?: string;
  situation?: string; // "Neuchâtel ; Faubourg de l'Hôpital 28"
  debut_enquete?: string;
  fin_enquete?: string;
  lien_avis?: string; // ancre HTML
  geom?: { Point?: { pos?: string } };
};

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  htmlEntities: true,
  isArray: (name) => name === "member",
});

export const neSitn: Collector = {
  source: "ne_sitn",

  async collect({ log }) {
    const doc = parser.parse(await fetchText(WFS_URL));
    const members: Record<string, Feature>[] = doc.FeatureCollection?.member ?? [];
    log(`${members.length} enquêtes en cours`);

    return members
      .map((m) => m.at034_autorisation_construire_pendant)
      .filter((f): f is Feature => Boolean(f?.instance_id))
      .map((f) => {
        const [east, north] = (f.geom?.Point?.pos ?? "").split(" ").map(Number);
        const avisUrl = f.lien_avis?.match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, "&") ?? null;
        const address = f.situation?.split(";").slice(1).join(";").trim() || null;
        return {
          source: "ne_sitn" as const,
          source_ref: String(f.instance_id),
          kind: "enquete",
          canton: "NE",
          commune: f.cadastre ?? null,
          address,
          nature: [f.demande_permis, f.type_construction].filter(Boolean).join(" — ") || null,
          description: f.description_ouvrage ?? null,
          lv95_east: Number.isFinite(east) ? east : null,
          lv95_north: Number.isFinite(north) ? north : null,
          published_on: f.debut_enquete ?? null,
          inquiry_start: f.debut_enquete ?? null,
          inquiry_end: f.fin_enquete ?? null,
          official_url: avisUrl,
          raw: f,
        };
      });
  },
};
