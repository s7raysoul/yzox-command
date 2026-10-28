import { fetchText, isoDate, sleep } from "./http";
import type { Collector, ProjectRecord } from "./types";

// Feuille officielle du canton de Fribourg, rubrique « Permis de construire et de démolir » (parution le vendredi).
// Une page par district, avec un tableau régulier : lieu | architecte ou mandataire | propriétaire, objet, n° FRIAC.
const BASE = "https://fo.fr.ch";
const REQUEST_DELAY_MS = 1500;

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  rsquo: "’",
  lsquo: "‘",
  laquo: "«",
  raquo: "»",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};

function decode(html: string) {
  return html
    .replace(/<sup>(.*?)<\/sup>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

/** Contenu des <p> d'une cellule, décodé et sans lignes vides. */
function paragraphs(cell: string) {
  const found = [...cell.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => decode(m[1]));
  return (found.length > 0 ? found : [decode(cell)]).filter(Boolean);
}

type Issue = { number: number; date: string };

/** Numéros de la Feuille officielle de l'année, avec leur date de parution. */
async function listIssues(year: number): Promise<Issue[]> {
  const html = await fetchText(`${BASE}/archive/${year}`);
  const issues: Issue[] = [];
  for (const row of html.split(/<tr[\s>]/).slice(1)) {
    const date = row.match(/<time datetime="(\d{4}-\d{2}-\d{2})T/)?.[1];
    const number = row.match(new RegExp(`href="/archive/${year}/(\\d+)"`))?.[1];
    if (date && number) issues.push({ number: Number(number), date });
  }
  return issues;
}

/** Pages de district de la rubrique « Permis de construire » d'un numéro. */
async function districtPages(year: number, issue: number) {
  const issueHtml = await fetchText(`${BASE}/archive/${year}/${issue}`);
  const rubric =
    [...issueHtml.matchAll(new RegExp(`href="/archive/${year}/${issue}/(\\d+)"[^>]*>([\\s\\S]*?)</a>`, "g"))].find((m) =>
      decode(m[2]).toLowerCase().includes("permis de construire"),
    )?.[1] ?? "21";
  await sleep(REQUEST_DELAY_MS);
  const rubricHtml = await fetchText(`${BASE}/archive/${year}/${issue}/${rubric}`);
  return [...new Set([...rubricHtml.matchAll(/href="\/node\/(\d+)"/g)].map((m) => m[1]))];
}

function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDate(d);
}

export function parseNotices(html: string, node: string, published: string): ProjectRecord[] {
  const table = html.match(/<table[\s\S]*?<\/table>/)?.[0] ?? "";
  const records: ProjectRecord[] = [];

  for (const [index, row] of [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].entries()) {
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => paragraphs(m[1]));
    if (cells.length < 3) continue;
    const [place, author, details] = cells;

    const coordIndex = place.findIndex((p) => /^\d{7}(\.\d+)?\/\d{7}(\.\d+)?$/.test(p));
    if (coordIndex < 1) continue; // ligne de titre de district
    const [east, north] = place[coordIndex].split("/").map(Number);

    const refLine = details.find((p) => /Ref\. FRIAC/i.test(p)) ?? "";
    const friac = refLine.match(/FRIAC:\s*([\w-]+)/i)?.[1];
    const parcel = refLine.split("/")[0].trim() || null;
    const body = details.filter((p) => p !== refLine);
    const [owner, ...descriptionParts] = body;
    const description = descriptionParts.join("\n") || null;

    // Architecte ou mandataire : nom(s) puis adresse ; l'adresse commence à la première ligne qui contient un chiffre.
    const addressStart = author.findIndex((line, i) => i > 0 && /\d/.test(line));
    const names = addressStart > 0 ? author.slice(0, addressStart) : author.slice(0, 1);
    const contact = addressStart > 0 ? author.slice(addressStart) : author.slice(1);

    records.push({
      source: "fr_fo",
      source_ref: friac ?? `FO-${published}-${node}-${index}`,
      kind: "enquete",
      canton: "FR",
      commune: place[0],
      address: place.slice(1, coordIndex).join(", ") || null,
      parcel,
      lv95_east: east,
      lv95_north: north,
      description,
      owner: owner ?? null,
      applicant: owner ?? null,
      architect: names.join(", ") || null,
      architect_contact: contact.join(", ") || null,
      published_on: published,
      inquiry_start: published,
      inquiry_end: addDays(published, /30 jours/i.test(description ?? "") ? 30 : 14),
      official_url: `${BASE}/node/${node}`,
      raw: { node, friac: friac ?? null, sans_appel_offres: /sans appel d.offres/i.test(description ?? "") },
    });
  }
  return records;
}

export const frFo: Collector = {
  source: "fr_fo",

  async collect({ since, log }) {
    const sinceIso = isoDate(since);
    const years = [...new Set([since.getFullYear(), new Date().getFullYear()])];
    const issues: (Issue & { year: number })[] = [];
    for (const year of years) {
      issues.push(...(await listIssues(year)).filter((i) => i.date >= sinceIso).map((i) => ({ ...i, year })));
      await sleep(REQUEST_DELAY_MS);
    }
    log(`${issues.length} numéros de la Feuille officielle depuis le ${sinceIso}`);

    const records: ProjectRecord[] = [];
    for (const issue of issues) {
      const nodes = await districtPages(issue.year, issue.number);
      for (const node of nodes) {
        await sleep(REQUEST_DELAY_MS);
        records.push(...parseNotices(await fetchText(`${BASE}/node/${node}`), node, issue.date));
      }
      log(`n° ${issue.number} (${issue.date}) : ${nodes.length} districts, ${records.length} avis au total`);
      await sleep(REQUEST_DELAY_MS);
    }
    return records;
  },
};
