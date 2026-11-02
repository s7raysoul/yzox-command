import { USER_AGENT } from "@/collectors/http";
import { BUILDING_RADIUS_M, buildingCandidates, parcelFromIdentify, type BuildingCandidate, type ParcelFacts } from "./facts";

// Lecture des services publics de geo.admin.ch pour un lieu (serveur) : parcelle de la mensuration officielle et bâtiments
// du registre fédéral. Gratuit, sans clé, « fair use » : une lecture par fiche ouverte, jamais en lot, jamais pendant le
// rendu d'une page (refreshPlace, après la réponse). Ne lève jamais : null et un code d'erreur court.

const IDENTIFY_URL = "https://api3.geo.admin.ch/rest/services/ech/MapServer/identify";
const TIMEOUT_MS = 4000;

type Read = { json: unknown; error?: undefined } | { json: null; error: string };

async function identify(params: Record<string, string>): Promise<Read> {
  const url = `${IDENTIFY_URL}?${new URLSearchParams({ geometryType: "esriGeometryPoint", sr: "2056", geometryFormat: "geojson", lang: "fr", ...params })}`;
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return { json: null, error: String(response.status) };
    try {
      return { json: await response.json() };
    } catch {
      return { json: null, error: "réponse illisible" };
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { json: null, error: name === "TimeoutError" || name === "AbortError" ? "délai dépassé" : "injoignable" };
  }
}

/** Parcelle au point (MN95), tolérance nulle : la parcelle qui contient le point. */
export async function identifyParcel(east: number, north: number): Promise<{ parcel: ParcelFacts | null; error?: string }> {
  const read = await identify({
    geometry: `${east},${north}`,
    layers: "all:ch.kantone.cadastralwebmap-farbe",
    tolerance: "0",
    returnGeometry: "true",
  });
  if (read.error) return { parcel: null, error: read.error };
  return { parcel: parcelFromIdentify(read.json) };
}

/**
 * Bâtiments du registre à 25 m du point : la tolérance est en pixels, d'où une étendue de 200 m pour 200 pixels (1 pixel =
 * 1 mètre). geometryFormat=geojson met les champs sous properties (identify).
 */
export async function identifyBuildings(east: number, north: number): Promise<{ buildings: BuildingCandidate[]; error?: string }> {
  const read = await identify({
    geometry: `${east},${north}`,
    layers: "all:ch.bfs.gebaeude_wohnungs_register",
    tolerance: String(BUILDING_RADIUS_M),
    mapExtent: `${east - 100},${north - 100},${east + 100},${north + 100}`,
    imageDisplay: "200,200,96",
    returnGeometry: "false",
  });
  if (read.error) return { buildings: [], error: read.error };
  return { buildings: buildingCandidates(read.json, { east, north }) };
}
