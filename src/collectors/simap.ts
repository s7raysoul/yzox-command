import type { Json } from "@/lib/database.types";
import { fetchJson, isoDate, sleep, stripHtml } from "./http";
import type { Collector, ProjectRecord } from "./types";

// API publique simap.ch : https://www.simap.ch/api-doc/
// Mention obligatoire : « Ceci n'est pas une publication officielle ; les données de simap.ch font foi ».
const BASE = "https://www.simap.ch/api";
const CANTONS = ["VD", "FR", "VS", "GE", "NE"];

type Multilingual = { fr?: string | null; de?: string | null; it?: string | null; en?: string | null } | null;

type SearchProject = {
  id: string;
  publicationId: string;
  projectNumber: string;
  title: Multilingual;
  publicationDate: string;
  procOfficeName: Multilingual;
  orderAddress?: { cantonId?: string; postalCode?: string; city?: Multilingual };
};

type SearchResponse = {
  projects: SearchProject[];
  pagination: { lastItem?: string | null; itemsPerPage: number };
};

type PublicationDetail = {
  "project-info"?: {
    procOfficeAddress?: { name?: Multilingual; email?: string | null };
  };
  procurement?: {
    orderDescription?: Multilingual;
    cpvCode?: { code: string; label?: Multilingual };
  };
  dates?: { offerDeadline?: string | null };
};

function pick(value: Multilingual | undefined) {
  return value ? (value.fr ?? value.de ?? value.it ?? value.en ?? null) : null;
}

export const simap: Collector = {
  source: "simap",

  async collect({ since, log }) {
    const found: SearchProject[] = [];
    let lastItem: string | undefined;

    do {
      const params = new URLSearchParams({
        projectSubTypes: "construction",
        newestPubTypes: "tender",
        newestPublicationFrom: isoDate(since),
      });
      for (const canton of CANTONS) params.append("orderAddressCantons", canton);
      if (lastItem) params.set("lastItem", lastItem);

      const page = await fetchJson<SearchResponse>(`${BASE}/publications/v2/project/project-search?${params}`);
      found.push(...page.projects);
      lastItem =
        page.projects.length === page.pagination.itemsPerPage ? (page.pagination.lastItem ?? undefined) : undefined;
      await sleep(300);
    } while (lastItem);

    log(`${found.length} appels d'offres trouvés`);

    const records: ProjectRecord[] = [];
    for (const project of found) {
      const canton = project.orderAddress?.cantonId;
      if (!canton || !CANTONS.includes(canton)) continue;

      const detail = await fetchJson<PublicationDetail>(
        `${BASE}/publications/v1/project/${project.id}/publication-details/${project.publicationId}`,
      );
      await sleep(300);

      const description = stripHtml(pick(detail.procurement?.orderDescription) ?? "");
      records.push({
        source: "simap",
        source_ref: project.id,
        kind: "appel_offres",
        canton,
        commune: pick(project.orderAddress?.city),
        title: pick(project.title),
        nature: pick(detail.procurement?.cpvCode?.label),
        description: description ? description.slice(0, 4000) : null,
        contracting_authority:
          pick(detail["project-info"]?.procOfficeAddress?.name) ?? pick(project.procOfficeName),
        contact_email: detail["project-info"]?.procOfficeAddress?.email ?? null,
        published_on: project.publicationDate,
        offer_deadline: detail.dates?.offerDeadline ?? null,
        official_url: `https://www.simap.ch/fr/project-detail/${project.id}`,
        raw: { search: project, detail } as unknown as Json,
      });
    }
    return records;
  },
};
