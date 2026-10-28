import { XMLParser } from "fast-xml-parser";
import { fetchJson, fetchText, isoDate, sleep } from "./http";
import type { Collector, ProjectRecord } from "./types";

// Bulletin officiel du Valais via l'API amtsblattportal.ch, rubrique BA-VS05 « Demande d'autorisation de construire ».
const API = "https://amtsblattportal.ch/api/v1/publications";

type ListResponse = {
  content: { meta: { id: string; publicationDate: string } }[];
  total: number;
};

type Terms = { fr?: string; de?: string };
type Subject = {
  naturalPerson?: { firstName?: string; officialName?: string };
  legalPerson?: { company?: { name?: string } };
};
type Element = {
  key?: string;
  subject?: Subject;
  valueText?: { term?: Terms };
  valueTextNeutral?: string | number;
};

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  htmlEntities: true,
  parseTagValue: false,
  isArray: (name) => name === "secondary",
});

function term(t: Terms | undefined) {
  return t?.fr ?? t?.de ?? null;
}

function personName(subject: Subject | undefined) {
  if (subject?.legalPerson?.company?.name) return subject.legalPerson.company.name;
  const p = subject?.naturalPerson;
  return p ? [p.firstName, p.officialName].filter(Boolean).join(" ") : null;
}

function namesFor(elements: Element[], key: string) {
  const names = elements.filter((e) => e.key === key).map((e) => personName(e.subject));
  return names.filter(Boolean).join(", ") || null;
}

export function parsePublication(xml: string, id: string): ProjectRecord | null {
  const pub = parser.parse(xml).publication;
  const meta = pub?.meta;
  const content = pub?.content;
  if (!meta?.publicationNumber) return null;

  const elements: Element[] = (content?.businessCase?.secondary ?? []).map((s: { element: Element }) => s.element);
  const value = (key: string) => {
    const e = elements.find((el) => el.key === key);
    return e ? (term(e.valueText?.term) ?? (e.valueTextNeutral != null ? String(e.valueTextNeutral) : null)) : null;
  };
  // Les entreprises (auteur de plans) passent avant les personnes : c'est l'interlocuteur à contacter.
  const framers = elements.filter((e) => e.key === "projectFramer");
  const architect =
    [...framers.filter((e) => e.subject?.legalPerson), ...framers.filter((e) => !e.subject?.legalPerson)]
      .map((e) => personName(e.subject))
      .filter(Boolean)
      .join(", ") || null;

  const [east, north] = (value("coordinates") ?? "").replace(/'/g, "").split(/\s+/).map(Number);

  return {
    source: "vs_amtsblatt",
    source_ref: meta.publicationNumber,
    kind: "enquete",
    canton: "VS",
    commune: term(content?.localization?.municipalityId?.term),
    parcel: value("parcel"),
    title: term(content?.businessCase?.primary?.element?.valueText?.term),
    applicant: namesFor(elements, "applicantParty"),
    owner: namesFor(elements, "landOwner"),
    architect,
    lv95_east: Number.isFinite(east) ? east : null,
    lv95_north: Number.isFinite(north) ? north : null,
    published_on: meta.publicationDate,
    inquiry_start: meta.publicationDate,
    inquiry_end: content?.reaction?.element?.deadline?.date ?? null,
    official_url: `${API}/${id}/pdf`,
    raw: { id, language: meta.language, caseNo: value("caseNo"), zone: value("zone") },
  };
}

export const vsAmtsblatt: Collector = {
  source: "vs_amtsblatt",

  async collect({ since, log }) {
    const ids: string[] = [];
    for (let page = 0; ; page++) {
      const params = new URLSearchParams({
        publicationStates: "PUBLISHED",
        tenant: "kabvs",
        subRubrics: "BA-VS05",
        "publicationDate.start": isoDate(since),
        "publicationDate.end": isoDate(new Date()),
        "pageRequest.size": "200",
        "pageRequest.page": String(page),
      });
      const list = await fetchJson<ListResponse>(`${API}?${params}`);
      ids.push(...list.content.map((c) => c.meta.id));
      if (list.content.length === 0 || ids.length >= list.total) break;
      await sleep(300);
    }
    log(`${ids.length} demandes publiées depuis le ${isoDate(since)}`);

    const records: ProjectRecord[] = [];
    // Une publication illisible ne doit pas faire échouer tout le passage ; on abandonne seulement si trop d'échecs.
    const failures: string[] = [];
    for (const id of ids) {
      try {
        const record = parsePublication(await fetchText(`${API}/${id}/xml`), id);
        if (record) records.push(record);
      } catch (e) {
        failures.push((e as Error).message);
        if (failures.length > Math.max(5, ids.length * 0.1)) {
          throw new Error(`${failures.length} publications illisibles (dernière erreur : ${failures.at(-1)})`);
        }
      }
      await sleep(300);
    }
    if (failures.length > 0) log(`${failures.length} publications ignorées (${failures[0]})`);
    return records;
  },
};
