import { fetchJson } from "./http";

type IdentifyResponse = {
  results: { attributes: { gemname: string; kanton: string; is_current_jahr: boolean } }[];
};

const cache = new Map<string, string | null>();

async function identify(point: string, timeInstant?: string) {
  const params = new URLSearchParams({
    geometry: point,
    geometryType: "esriGeometryPoint",
    sr: "2056",
    layers: "all:ch.swisstopo.swissboundaries3d-gemeinde-flaeche.fill",
    tolerance: "0",
    returnGeometry: "false",
    lang: "fr",
  });
  if (timeInstant) params.set("timeInstant", timeInstant);
  const data = await fetchJson<IdentifyResponse>(
    `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?${params}`,
  );
  return data.results;
}

/** Retrouve la commune d'un point LV95 via le service fédéral geo.admin.ch. */
export async function communeFromLv95(east: number, north: number): Promise<string | null> {
  const point = `${Math.round(east)},${Math.round(north)}`;
  if (cache.has(point)) return cache.get(point) ?? null;

  // Sans année, le service renvoie toutes les versions historiques de la commune depuis 1850.
  // En début d'année, le millésime courant peut manquer : on retombe alors sur la liste complète.
  let results = await identify(point, String(new Date().getFullYear()));
  if (results.length === 0) results = await identify(point);

  const current = results.find((r) => r.attributes.is_current_jahr) ?? results[0];
  const name = current?.attributes.gemname ?? null;
  cache.set(point, name);
  return name;
}
