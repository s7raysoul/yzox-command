import { XMLParser } from "fast-xml-parser";
import { extractText, getDocumentProxy } from "unpdf";
import { TempsEcoule, fetchBytes, fetchText, sleep } from "./http";
import type { Collector } from "./types";

// WFS public du SITN (fair use : 20 requêtes/min, mention « © SITN »).
// Un seul appel par passage : toutes les enquêtes en cours (~150). Le plan publié d'un devis relit la même couche (src/quotes/sitn-plan.ts).
export const SITN_WFS_URL =
  "https://sitn.ne.ch/services/wms?MAP=services&SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature" +
  "&TYPENAMES=at034_autorisation_construire_pendant&COUNT=1000";

// Les noms (requérant, auteur des plans) ne figurent que dans le PDF de chaque avis.
// 3,5 s entre deux PDF pour rester sous 20 requêtes/min ; le reste est repris au passage suivant.
const PDF_DELAY_MS = 3500;
const MAX_PDF_PER_RUN = 60;

export type SitnFeature = {
  cadastre?: string;
  instance_id?: string | number;
  demande_permis?: string;
  type_construction?: string;
  description_ouvrage?: string;
  situation?: string; // "Neuchâtel ; Faubourg de l'Hôpital 28"
  debut_enquete?: string;
  fin_enquete?: string;
  lien_avis?: string; // ancre HTML
  lien_plan?: string; // ancre HTML vers le plan (doctype=plan), ou « PLAN pas disponible »
  geom?: { Point?: { pos?: string } };
};

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  htmlEntities: true,
  isArray: (name) => name === "member",
});

// Libellés des rubriques de l'avis, dans l'ordre où ils apparaissent.
const AVIS_LABELS = [
  "Commune",
  "L'enquête publique",
  "Publication FAO",
  "Dossier SATAC",
  "Parcelle(s) et coordonnées",
  "Situation",
  "Description de l'ouvrage",
  "Requérant(s)",
  "Auteur(s) des plans",
  "Demande de permis de construire",
  "Affectation de la zone",
  "Autorisation(s) spéciale(s)",
  "Particularités",
  "La pose de perches",
  "Les plans peuvent",
  "Les oppositions",
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NEXT_LABEL = AVIS_LABELS.map(escape).join("|");

/** Lit la valeur d'une rubrique de l'avis, éventuellement sur plusieurs lignes. */
function avisField(text: string, label: string) {
  const match = text.match(new RegExp(`${escape(label)}\\s*:([\\s\\S]*?)(?=\\n(?:${NEXT_LABEL})|$)`));
  const value = match?.[1].replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
  return value || null;
}

export function parseAvis(text: string) {
  const parcels = avisField(text, "Parcelle(s) et coordonnées");
  return {
    applicant: avisField(text, "Requérant(s)"),
    architect: avisField(text, "Auteur(s) des plans"),
    // « 1151 - Brot-Plamboz ; 1152 - Brot-Plamboz ; 2546076/1201977 » : on retire les coordonnées.
    parcel: parcels?.split(";").map((p) => p.trim()).filter((p) => p && !/^\d{7}\/\d{7}$/.test(p)).join(" ; ") || null,
  };
}

/** Enquêtes d'une réponse du WFS. */
export function parseFeatures(xml: string): SitnFeature[] {
  const doc = parser.parse(xml);
  const members: Record<string, SitnFeature>[] = doc.FeatureCollection?.member ?? [];
  return members.map((m) => m.at034_autorisation_construire_pendant).filter((f): f is SitnFeature => Boolean(f?.instance_id));
}

export const neSitn: Collector = {
  source: "ne_sitn",

  async collect({ log }) {
    const features = parseFeatures(await fetchText(SITN_WFS_URL));
    log(`${features.length} enquêtes en cours`);

    return features.map((f) => {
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

  // applicant à null = avis jamais lu. Après lecture, une rubrique vide est enregistrée comme "" pour ne pas relire le PDF.
  async enrich(records, { log }) {
    const pending = records.filter((r) => r.applicant == null && r.official_url);
    const batch = pending.slice(0, MAX_PDF_PER_RUN);
    let read = 0;
    for (const record of batch) {
      try {
        const pdf = await getDocumentProxy(await fetchBytes(record.official_url!));
        const { text } = await extractText(pdf, { mergePages: true });
        const avis = parseAvis(text);
        record.applicant = avis.applicant ?? "";
        record.architect = avis.architect ?? "";
        record.parcel = avis.parcel ?? record.parcel ?? null;
        read++;
      } catch (e) {
        // Le temps de la collecte est passé : on s'arrête là (les avis déjà lus gardent leurs noms), la collecte le dira.
        if (e instanceof TempsEcoule) throw e;
        // PDF indisponible : on réessaiera au prochain passage.
      }
      await sleep(PDF_DELAY_MS);
    }
    if (batch.length > 0) {
      log(`${read} avis PDF lus${pending.length > batch.length ? `, ${pending.length - batch.length} restants au prochain passage` : ""}`);
    }
  },
};
