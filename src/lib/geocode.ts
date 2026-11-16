import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchJson, sleep, stripHtml, USER_AGENT } from "@/collectors/http";
import type { Database } from "./database.types";
import { isInSwitzerland, lv95ToWgs84 } from "./swiss-coords";

// Service de recherche de geo.admin.ch (swisstopo) : communes, localités postales et adresses, coordonnées en MN95.
const SEARCH_URL = "https://api3.geo.admin.ch/rest/services/api/SearchServer";

type SearchResponse = { results?: { attrs?: { label?: string; x?: number; y?: number } }[] };

export type GeocodedLocality = { east: number; north: number; label: string };

/** Texte comparable : sans accents ni majuscules, la ponctuation en espaces. */
const comparable = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const CANTONS = new Set(["ag", "ai", "ar", "be", "bl", "bs", "fr", "ge", "gl", "gr", "ju", "lu", "ne", "nw", "ow", "sg", "sh", "so", "sz", "tg", "ti", "ur", "vd", "vs", "zg", "zh"]);

/**
 * Le nom d'une localité, comparable : sans numéro postal ni canton (« 1213 Petit-Lancy », « Sion (VS) », « Corsier GE »,
 * « 1000 Lausanne 26 »), sans accents ni majuscules, « St » et « Ste » écrits « saint » et « sainte », sans article au début
 * (« La Chaux-de-Fonds » = « Chaux-de-Fonds »).
 */
function nomDeLocalite(texte: string): { nom: string; canton: string | null } {
  let mots = comparable(texte.replace(/^\s*ch-/i, "")).split(" ").filter(Boolean);
  mots = mots.filter((m) => !/^\d{4}$/.test(m));
  let canton: string | null = null;
  // Le canton et le numéro de quartier, à la fin (« (VS) », « GE », « 26 »).
  while (mots.length > 1 && (CANTONS.has(mots[mots.length - 1]) || /^\d{1,2}$/.test(mots[mots.length - 1]))) {
    const m = mots.pop()!;
    if (CANTONS.has(m)) canton ??= m;
  }
  mots = mots.map((m) => (m === "st" ? "saint" : m === "ste" ? "sainte" : m));
  if (mots.length > 1 && ["la", "le", "les", "l"].includes(mots[0])) mots = mots.slice(1);
  return { nom: mots.join(" "), canton };
}

/**
 * Le résultat du service est-il bien la localité saisie ? Le nom saisi est le nom ENTIER de la localité du résultat (« Lancy »
 * n'est pas « Petit-Lancy », « Vevey » n'est pas « Corsier-sur-Vevey » ; « St-Prex » est « Saint-Prex »), et pas dans un autre
 * canton quand les deux le disent ; ou son numéro postal est celui du résultat. Sinon : pas de position.
 */
export function libelleCorrespond(label: string, saisie: string): boolean {
  const npa = /(?<!\d)(\d{4})(?!\d)/.exec(saisie)?.[1];
  if (npa && ` ${comparable(label)} `.includes(` ${npa} `)) return true;
  const b = nomDeLocalite(saisie);
  if (!b.nom) return false;
  // Un nom bilingue écrit avec une barre (« 2502 Biel/Bienne ») : chacun de ses noms vaut (« Bienne », « Biel »). Un nom
  // traduit sans barre (« Murten » pour « Morat ») ne se reconnaît pas : le numéro postal reste la seule voie.
  const tout = nomDeLocalite(label);
  // Le nom entier (« Biel/Bienne » tapé tel quel), puis chacun de ses noms.
  const noms = label.includes("/") ? [tout, ...label.split("/").map((morceau) => nomDeLocalite(morceau))] : [tout];
  return noms.some((a) => a.nom === b.nom && !((a.canton ?? tout.canton) && b.canton && (a.canton ?? tout.canton) !== b.canton));
}

/**
 * Localité de base (« Bulle », « 1630 Bulle ») → position MN95. Null si introuvable, ou si le premier résultat n'est pas la
 * localité saisie (libelleCorrespond) ; lève une erreur si geo.admin.ch ne répond pas dans le délai. Ce qui part vers le
 * service : la localité saisie seule (100 caractères au plus).
 */
export async function geocodeLocality(text: string, { timeoutMs = 8000 } = {}): Promise<GeocodedLocality | null> {
  const query = text.trim().slice(0, 100);
  if (!query) return null;
  const params = new URLSearchParams({ searchText: query, type: "locations", origins: "zipcode,gg25", sr: "2056", limit: "1" });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("geo.admin.ch ne répond pas.")), timeoutMs);
  });
  try {
    const data = await Promise.race([fetchJson<SearchResponse>(`${SEARCH_URL}?${params}`), timeout]);
    const attrs = data.results?.[0]?.attrs;
    // Attention : dans la réponse, x est la coordonnée nord et y la coordonnée est.
    const east = Number(attrs?.y);
    const north = Number(attrs?.x);
    if (!attrs || !Number.isFinite(east) || !Number.isFinite(north) || !isInSwitzerland(east, north)) return null;
    const label = stripHtml(attrs.label ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    // Le premier résultat n'est gardé que s'il est bien la localité saisie : jamais la position d'une autre.
    if (!label || !libelleCorrespond(label, query)) return null;
    return { east, north, label };
  } finally {
    clearTimeout(timer);
  }
}

export type GeocodedAddress = { lat: number; lon: number; label: string };

/**
 * Adresse postale (« Chemin des Vignes 4, 2022 Bevaix ») → position WGS84 du bâtiment, par le registre des adresses de
 * geo.admin.ch. Le service classe les adresses proches avant l'adresse exacte quand elle n'existe pas (« Chemin des
 * Vignes-Perdues 4 ») : on garde le premier résultat qu'accept approuve, pas le premier tout court. Une seule tentative,
 * coupée au délai : null si rien ne convient, hors de Suisse ou si le service ne répond pas.
 */
export async function geocodeAddress(
  text: string,
  { timeoutMs = 5000, accept = () => true }: { timeoutMs?: number; accept?: (label: string) => boolean } = {},
): Promise<GeocodedAddress | null> {
  const query = text.trim().slice(0, 200);
  if (!query) return null;
  const params = new URLSearchParams({ searchText: query, type: "locations", origins: "address", sr: "2056", limit: "10" });
  try {
    const res = await fetch(`${SEARCH_URL}?${params}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as SearchResponse;
    for (const { attrs } of data.results ?? []) {
      // Comme pour les localités : x est la coordonnée nord et y la coordonnée est.
      const position = attrs ? lv95ToWgs84(Number(attrs.y), Number(attrs.x)) : null;
      if (!position) continue;
      // « Chemin des Vignes 4 <b>2022 Bevaix</b> » : une virgule avant le NPA, comme dans les adresses des projets.
      const label = stripHtml(attrs?.label ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/(?<!,) (\d{4}) (?=\D+$)/, ", $1 ")
        .slice(0, 200);
      if (label && accept(label)) return { ...position, label };
    }
    return null;
  } catch {
    return null;
  }
}

/** Entreprises dont la localité de base n'a pas encore de position (fiches anciennes, geo.admin.ch indisponible). */
export async function geocodeMissingCompanies(admin: SupabaseClient<Database>) {
  const { data: companies, error } = await admin
    .from("companies")
    .select("id, base_locality")
    .not("base_locality", "is", null)
    .is("base_east", null)
    .limit(50);
  if (error) throw new Error(error.message);

  let updated = 0;
  for (const company of companies ?? []) {
    const found = await geocodeLocality(company.base_locality!).catch(() => null);
    if (found) {
      // La localité a pu changer entre-temps : on n'écrit que si elle est toujours la même.
      const { data } = await admin
        .from("companies")
        .update({ base_east: found.east, base_north: found.north, base_label: found.label })
        .eq("id", company.id)
        .eq("base_locality", company.base_locality!)
        .is("base_east", null)
        .select("id");
      updated += data?.length ?? 0;
    }
    await sleep(300);
  }
  return { updated };
}
