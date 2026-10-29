import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchJson, sleep, stripHtml } from "@/collectors/http";
import type { Database } from "./database.types";
import { isInSwitzerland } from "./swiss-coords";

// Service de recherche de geo.admin.ch (swisstopo) : communes et localités postales, coordonnées en MN95.
const SEARCH_URL = "https://api3.geo.admin.ch/rest/services/api/SearchServer";

type SearchResponse = { results?: { attrs?: { label?: string; x?: number; y?: number } }[] };

export type GeocodedLocality = { east: number; north: number; label: string };

/**
 * Localité de base (« Bulle », « 1630 Bulle ») → position MN95. Null si introuvable ;
 * lève une erreur si geo.admin.ch ne répond pas dans le délai.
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
    return { east, north, label: stripHtml(attrs.label ?? "").slice(0, 120) || query };
  } finally {
    clearTimeout(timer);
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
