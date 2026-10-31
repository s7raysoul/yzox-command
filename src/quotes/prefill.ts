import type { Json } from "@/lib/database.types";
import { projectHeading } from "@/lib/format";

// Score minimal d'une entreprise pour être cochée d'avance : le même que celui des projets pertinents de l'accueil.
export const PREFILL_MIN_SCORE = 2;

export type QuotePrefill = {
  projectId: string;
  title: string;
  clientName: string;
  clientAddress: string;
  description: string;
  companyIds: string[];
};

export type PrefillProject = {
  id: string;
  kind: string;
  title: string | null;
  description: string | null;
  nature: string | null;
  address: string | null;
  commune: string | null;
  applicant: string | null;
  owner: string | null;
  contracting_authority: string | null;
  raw: Json | null;
  project_analyses?: { summary: string | null } | { summary: string | null }[] | null;
};

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Texte non vide, ou chaîne vide (les avis lus sans rubrique « Requérant(s) » enregistrent ""). */
function text(value: string | null | undefined) {
  return value?.replace(/\s+/g, " ").trim() ?? "";
}

/** Champ texte de l'annonce simap, multilingue : français d'abord, comme sur la fiche du projet. */
function pick(value: unknown) {
  if (typeof value === "string") return text(value);
  if (value && typeof value === "object") {
    const m = value as Record<string, unknown>;
    for (const lang of ["fr", "de", "it", "en"]) if (typeof m[lang] === "string" && text(m[lang] as string)) return text(m[lang] as string);
  }
  return "";
}

/** Adresse de l'adjudicateur d'un appel d'offres (le client), sur deux lignes ; vide si l'annonce ne la donne pas. */
function authorityAddress(raw: Json | null) {
  const detail = (raw as Record<string, unknown> | null)?.detail as Record<string, unknown> | undefined;
  const office = (detail?.["project-info"] as Record<string, unknown> | undefined)?.procOfficeAddress as Record<string, unknown> | undefined;
  if (!office) return "";
  const street = pick(office.street);
  const city = [pick(office.postalCode), pick(office.city)].filter(Boolean).join(" ");
  return street && city ? `${street}\n${city}` : "";
}

/**
 * Requérant ou propriétaire publié avec son adresse (« Jean Dupont, chemin des Prés 4, 1616 Attalens » dans la Feuille
 * officielle de Fribourg) : le nom va dans « Client », l'adresse dans « Adresse du client ». Sans numéro postal final, tout
 * reste dans le nom. Plusieurs personnes séparées par « ; » (« A, 2400 Le Locle; B, 2400 Le Locle » à Neuchâtel,
 * « Propriétaire: A, …; requérante: B, … » à Fribourg) : seule la première est reprise, sans son rôle.
 */
function splitPerson(value: string) {
  const first = value.split(";")[0].replace(/^(?:propri[ée]taires?|requ[ée]rant(?:\(e\)|e)?s?)\s*:\s*/i, "").trim();
  // Tirets ou séparateurs laissés en fin de partie par la source (« Jean-Pierre Kuntzer -, 2525 Le Landeron »).
  const parts = first
    .split(",")
    .map((p) => p.replace(/[\s;:–—-]+$/u, "").trim())
    .filter(Boolean);
  const street = parts.findIndex((p, i) => i > 0 && /\d/.test(p));
  if (street < 1 || !/^\d{4}\s+\S/.test(parts.at(-1) ?? "")) return { name: first, address: "" };
  return { name: parts.slice(0, street).join(", "), address: parts.slice(street).join("\n") };
}

/**
 * Champs du formulaire « Nouveau devis » tirés d'un projet trouvé. Le client n'est rempli que s'il est connu (adjudicateur,
 * requérant ou propriétaire), son adresse seulement si elle est publiée avec lui : l'adresse du chantier n'est pas celle du client.
 */
export function quotePrefill(project: PrefillProject, companyIds: string[]): QuotePrefill {
  const tender = project.kind === "appel_offres";
  const client = tender
    ? { name: text(project.contracting_authority), address: authorityAddress(project.raw) }
    : splitPerson(text(project.applicant) || text(project.owner));
  const place = [text(project.address), text(project.commune)].filter(Boolean).join(", ");
  const nature = text(project.nature);
  const body = project.description?.trim() ?? "";
  const description = [place && `Lieu du chantier : ${place}`, nature && !body.includes(nature) && `Nature : ${nature}`]
    .filter(Boolean)
    .join("\n");
  return {
    projectId: project.id,
    title: clip(text(projectHeading(project, "")), 200),
    clientName: clip(client.name, 200),
    clientAddress: client.name ? clip(client.address, 500) : "",
    description: clip([description, body].filter(Boolean).join("\n\n"), 10_000),
    companyIds,
  };
}
