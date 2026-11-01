import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { geocodeAddress } from "@/lib/geocode";

// Lieu des travaux d'un devis, pour la vue aérienne (espace client, « Chantier signé », fiche du devis) : la position du
// projet lié, sinon celle de l'adresse du client géocodée au serveur.

type Admin = SupabaseClient<Database>;

export type QuoteSite = { lat: number; lon: number; label: string; source: "projet" | "adresse" };

type SiteProject = { lat: number | null; lon: number | null; address?: string | null; commune?: string | null; canton?: string | null };
type SiteQuote = { site_lat: number | null; site_lon: number | null; site_label: string | null; show_site: boolean };

/** Même emprise que la contrainte SQL quotes_site_in_switzerland. */
function inSwitzerland(lat: number | null, lon: number | null): boolean {
  return lat != null && lon != null && lat >= 45.7 && lat <= 47.9 && lon >= 5.9 && lon <= 10.6;
}

/**
 * Lieu à montrer : le projet lié s'il a des coordonnées en Suisse, sinon l'adresse du client localisée (seulement si
 * l'entreprise montre la vue aérienne), sinon rien.
 */
export function pickQuoteSite({ project, quote }: { project: SiteProject | null | undefined; quote: SiteQuote }): QuoteSite | null {
  if (project && inSwitzerland(project.lat, project.lon)) {
    const place = [project.commune?.trim(), project.canton].filter(Boolean).join(", ");
    return { lat: project.lat!, lon: project.lon!, label: project.address?.trim() || place, source: "projet" };
  }
  if (quote.show_site && inSwitzerland(quote.site_lat, quote.site_lon)) {
    return { lat: quote.site_lat!, lon: quote.site_lon!, label: quote.site_label ?? "", source: "adresse" };
  }
  return null;
}

// NPA suisse : 4 chiffres, sans 0 en tête, isolés.
const NPA_RE = /(?<!\d)[1-9]\d{3}(?!\d)/g;

// Abréviations courantes des noms de rue, développées des deux côtés : « Ch. des Vignes » vaut « Chemin des Vignes ».
const STREET_WORDS: Record<string, string> = {
  ch: "chemin",
  chem: "chemin",
  av: "avenue",
  ave: "avenue",
  rte: "route",
  bd: "boulevard",
  bld: "boulevard",
  boul: "boulevard",
  pl: "place",
  imp: "impasse",
  st: "saint",
  ste: "sainte",
};

/** Nom de rue comparable : minuscules, sans accents ni ponctuation (tirets et apostrophes comptent comme des espaces). */
function normalizeStreet(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => STREET_WORDS[word] ?? word.replace(/str$/, "strasse"))
    .join(" ");
}

type HouseNumber = { base: number; letter: string };

// Numéro en fin de ligne (« 4 », « 4a », « 12 bis », « 4.1 » pour une entrée du registre), ou en tête (« 4 chemin des Vignes »).
const TRAILING_NUMBER_RE = /^(.*?)[\s,]+(\d+)\s?(bis|ter|[a-z])?(?:\.\d+)?$/i;
const LEADING_NUMBER_RE = /^(\d+)\s?(bis|ter|[a-z])?[\s,]+(.+)$/i;

function parseStreetLine(line: string): { street: string; number: HouseNumber | null } {
  const text = line.trim();
  const trailing = text.match(TRAILING_NUMBER_RE);
  const leading = trailing ? null : text.match(LEADING_NUMBER_RE);
  const [street, base, letter] = trailing
    ? [trailing[1], trailing[2], trailing[3]]
    : leading
      ? [leading[3], leading[1], leading[2]]
      : [text, undefined, undefined];
  return { street: normalizeStreet(street), number: base ? { base: Number(base), letter: letter?.toLowerCase() ?? "" } : null };
}

/** Même numéro : « 4 » vaut « 4a » ou « 4.1 » (le même bâtiment ou son voisin), mais pas « 14 » ni « 4b » pour « 4a ». */
function sameNumber(wanted: HouseNumber, found: HouseNumber | null): boolean {
  return Boolean(found && found.base === wanted.base && (!wanted.letter || !found.letter || found.letter === wanted.letter));
}

/** Texte avant la dernière occurrence du NPA (sans « CH- » ni virgule), ou null si le NPA n'y est pas. */
function beforeNpa(text: string, npa: string): string | null {
  const at = [...text.matchAll(NPA_RE)].filter((match) => match[0] === npa).at(-1)?.index;
  return at === undefined ? null : text.slice(0, at).replace(/(?:\bCH)?[\s,-]*$/i, "").trim();
}

/**
 * Résultat accepté seulement s'il porte le NPA de l'adresse cherchée (le dernier de l'adresse, celui de la localité) et la
 * même rue qu'une de ses lignes, au mot près une fois normalisée ; si cette ligne a un numéro, le résultat doit l'avoir aussi.
 */
export function addressMatches(query: string, label: string): boolean {
  const npa = query.match(NPA_RE)?.at(-1);
  const place = npa ? beforeNpa(label, npa) : null;
  if (!npa || place === null) return false;
  const found = parseStreetLine(place);
  if (!found.street) return false;
  return query.split(/[,\n]/).some((part) => {
    const line = parseStreetLine(beforeNpa(part, npa) ?? part);
    return line.street === found.street && (!line.number || sameNumber(line.number, found.number));
  });
}

// Début d'une rue sans numéro, une fois normalisée (« Chemin des Vignes-Perdues », « Grand-Rue », « Bahnhofstrasse ») :
// une ligne qui ne commence pas ainsi (« Jean Dupont », « Garage de la Place SA ») n'est pas prise pour une rue.
const STREET_START_RE =
  /^(?:(?:grand|grande|petit|petite|vieux|vieille|alte|obere|untere|neue) )?(?:chemin|rue|ruelle|route|avenue|boulevard|place|impasse|allee|quai|sentier|passage|promenade|esplanade|square|cour|clos|montee|rampe|faubourg|chaussee|via|viale|vicolo|piazza|[a-z]*(?:strasse|weg|gasse|platz))(?: |$)/;

/**
 * Adresse envoyée au géocodage : sa partie postale seulement, parties jointes par « , » (le nom du client n'est jamais
 * envoyé). Elle commence à la première partie chiffrée (rue et numéro, case postale, NPA) : ce qui précède (« M. Jean
 * Dupont », « c/o … ») reste chez nous. Sans numéro avant le NPA, la ligne juste avant n'est gardée que si c'est une rue.
 */
export function addressQuery(address: string | null, clientName: string | null) {
  const name = clientName?.replace(/\s+/g, " ").trim().toLowerCase();
  const parts = (address ?? "")
    .split(/\r?\n|,/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part && part.toLowerCase() !== name);
  // Pas NPA_RE ici : avec le drapeau g, .test garde sa position d'un appel à l'autre.
  const npa = parts.findLastIndex((part) => /(?<!\d)[1-9]\d{3}(?!\d)/.test(part));
  if (npa < 0) return "";
  let start = parts.findIndex((part) => /\d/.test(part));
  if (start === npa && npa > 0 && STREET_START_RE.test(normalizeStreet(parts[npa - 1]))) start = npa - 1;
  return parts.slice(start).join(", ");
}

/**
 * Localise l'adresse du client d'un devis sans projet et garde le résultat (même un échec, pour ne pas réessayer à chaque
 * envoi ; force pour relancer). Sans effet si le projet lié a des coordonnées. Ne lève jamais d'erreur : l'enregistrement
 * et l'envoi du devis n'en dépendent pas. Renvoie la position trouvée, sinon null.
 */
export async function resolveQuoteSite(
  admin: Admin,
  quoteId: string,
  { force = false, timeoutMs = 5000 }: { force?: boolean; timeoutMs?: number } = {},
): Promise<{ lat: number; lon: number; label: string } | null> {
  try {
    const { data: quote, error } = await admin
      .from("quotes")
      .select("client_name, client_address, site_located_at, projects(lat, lon)")
      .eq("id", quoteId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!quote) return null;
    if (quote.projects && inSwitzerland(quote.projects.lat, quote.projects.lon)) return null;
    if (quote.site_located_at && !force) return null;

    const query = addressQuery(quote.client_address, quote.client_name);
    const found = query ? await geocodeAddress(query, { timeoutMs, accept: (label) => addressMatches(query, label) }) : null;
    const site = found && inSwitzerland(found.lat, found.lon) ? found : null;

    let update = admin
      .from("quotes")
      .update({ site_lat: site?.lat ?? null, site_lon: site?.lon ?? null, site_label: site?.label ?? null, site_located_at: new Date().toISOString() })
      .eq("id", quoteId);
    // L'adresse a pu changer pendant la recherche : la position n'est écrite que pour celle qui a été cherchée.
    update = quote.client_address === null ? update.is("client_address", null) : update.eq("client_address", quote.client_address);
    const { error: updateError } = await update;
    if (updateError) throw new Error(updateError.message);
    return site;
  } catch (e) {
    console.error(`Devis ${quoteId} : lieu des travaux non localisé`, (e as Error).message);
    return null;
  }
}
