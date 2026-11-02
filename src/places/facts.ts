import { registryDay, type Building } from "./regbl-codes";

// Faits publics d'un lieu (module pur) : lecture des réponses de geo.admin.ch (« identify ») pour la parcelle de la
// mensuration officielle et les bâtiments du registre fédéral (RegBL). Aucune donnée de personne n'est gardée : ni adresse,
// ni propriétaire, ni requérant.

/** Parcelle au point lu : n° (« 952 », « DP 1026 »), EGRID, canton, contours MN95 au décimètre ; point : lue au point publié
 *  du projet, ou au bâtiment le plus proche quand le point publié tombe sur le domaine public. */
export type ParcelFacts = { number: string; egrid: string | null; canton: string; rings: [number, number][][]; point: "publie" | "batiment" };

/** Candidat du registre : un bâtiment, plus ce qui sert à le choisir (statut, surface) et sa position (relecture de la parcelle). */
export type BuildingCandidate = Building & { gstat: number | null; garea: number | null; east: number; north: number };

/** Bâtiment le plus loin du point publié encore retenu, en mètres (tolérance de la lecture du registre). */
export const BUILDING_RADIUS_M = 25;
/** Surface au sol minimale : les annexes, garages et abris plus petits sont écartés. */
const MIN_AREA_M2 = 25;
/** GSTAT 1004 : bâtiment existant. */
const EXISTING = 1004;
const MAX_VERTICES = 400;
const SIMPLIFY_TOLERANCE_M = 0.5;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function results(json: unknown): Json[] {
  return isObject(json) && Array.isArray(json.results) ? json.results.filter(isObject) : [];
}

/** Champs d'un résultat : sous properties avec geometryFormat=geojson, sous attributes sans. */
function fieldsOf(result: Json): Json {
  if (isObject(result.properties)) return result.properties;
  return isObject(result.attributes) ? result.attributes : {};
}

function text(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function int(value: unknown): number | null {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? Math.round(number) : null;
}

function coordinate(value: unknown): number | null {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : null;
}

const tenth = (value: number) => Math.round(value * 10) / 10;

function isPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number";
}

function ringOf(value: unknown): [number, number][] | null {
  if (!Array.isArray(value)) return null;
  const points = value.filter(isPoint).map((p) => [p[0], p[1]] as [number, number]);
  return points.length >= 3 ? points : null;
}

/** Anneaux d'une géométrie GeoJSON : un polygone (contour et enclaves) ou plusieurs (parcelle en plusieurs morceaux). */
function ringsOf(geometry: unknown): [number, number][][] {
  if (!isObject(geometry) || !Array.isArray(geometry.coordinates)) return [];
  const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : geometry.type === "Polygon" ? [geometry.coordinates] : [];
  return polygons
    .flatMap((polygon) => (Array.isArray(polygon) ? polygon : []))
    .flatMap((ring) => {
      const points = ringOf(ring);
      return points ? [points] : [];
    });
}

/** Premier résultat de la couche des parcelles (Polygon ou MultiPolygon) ; null sans parcelle au point (lac, hors cadastre). */
export function parcelFromIdentify(json: unknown): ParcelFacts | null {
  for (const result of results(json)) {
    const fields = fieldsOf(result);
    const number = text(fields.number);
    const rings = ringsOf(result.geometry);
    if (!number || rings.length === 0) continue;
    return {
      number,
      egrid: text(fields.egris_egrid) ?? text(fields.egrid),
      canton: text(fields.ak) ?? text(fields.label) ?? "",
      rings: simplifyRings(rings),
      point: "publie",
    };
  }
  return null;
}

/** « DP 1026 » : domaine public (route, chemin), sans bâtiment ni propriétaire privé. */
export function isPublicDomain(p: ParcelFacts): boolean {
  return /^DP\b/i.test(p.number.trim());
}

/**
 * Bâtiments du registre autour du point, un par EGID (une entrée par adresse dans la réponse) ; distance mesurée depuis le
 * point publié jusqu'aux coordonnées du bâtiment (gkode, gkodn), au décimètre. Les dates « - » deviennent null, les autres
 * AAAA-MM-JJ.
 */
export function buildingCandidates(json: unknown, point: { east: number; north: number }): BuildingCandidate[] {
  const byEgid = new Map<string, BuildingCandidate>();
  for (const result of results(json)) {
    const f = fieldsOf(result);
    const egid = text(f.egid);
    const east = coordinate(f.gkode) ?? coordinate(f.dkode);
    const north = coordinate(f.gkodn) ?? coordinate(f.dkodn);
    if (!egid || east == null || north == null) continue;
    const candidate: BuildingCandidate = {
      egid,
      egrid: text(f.egrid),
      lparz: text(f.lparz),
      gkat: int(f.gkat),
      gbauj: int(f.gbauj),
      gbaup: int(f.gbaup),
      gastw: int(f.gastw),
      ganzwhg: int(f.ganzwhg),
      gwaerzh1: int(f.gwaerzh1),
      genh1: int(f.genh1),
      gwaerdath1: registryDay(text(f.gwaerdath1)),
      gwaerzw1: int(f.gwaerzw1),
      genw1: int(f.genw1),
      gwaerdatw1: registryDay(text(f.gwaerdatw1)),
      distance_m: tenth(Math.hypot(east - point.east, north - point.north)),
      gstat: int(f.gstat),
      garea: int(f.garea),
      east,
      north,
    };
    const known = byEgid.get(egid);
    if (!known || candidate.distance_m < known.distance_m) byEgid.set(egid, candidate);
  }
  return [...byEgid.values()];
}

type Candidate = Building & Partial<Pick<BuildingCandidate, "gstat" | "garea">>;

/** Candidat retenu, avec ses champs de choix et sa position (refreshPlace relit la parcelle au bâtiment). */
export function pickCandidate<T extends Candidate>(candidates: readonly T[], parcelEgrid: string | null): T | null {
  const kept = candidates
    .filter((c) => (c.gstat == null || c.gstat === EXISTING) && (c.garea == null || c.garea >= MIN_AREA_M2) && c.distance_m <= BUILDING_RADIUS_M)
    .sort((a, b) => a.distance_m - b.distance_m);
  return (parcelEgrid ? kept.find((c) => c.egrid === parcelEgrid) : undefined) ?? kept[0] ?? null;
}

/** Les seuls champs de Building : ce qui est gardé en cache (project_places.building). */
export function toBuilding(c: Candidate): Building {
  return {
    egid: c.egid,
    egrid: c.egrid,
    lparz: c.lparz,
    gkat: c.gkat,
    gbauj: c.gbauj,
    gbaup: c.gbaup,
    gastw: c.gastw,
    ganzwhg: c.ganzwhg,
    gwaerzh1: c.gwaerzh1,
    genh1: c.genh1,
    gwaerdath1: c.gwaerdath1,
    gwaerzw1: c.gwaerzw1,
    genw1: c.genw1,
    gwaerdatw1: c.gwaerdatw1,
    distance_m: c.distance_m,
  };
}

/** Bâtiment existant (GSTAT 1004), de 25 m² au moins (annexes et garages écartés ; surface inconnue gardée), à 25 m au plus ;
 *  d'abord ceux de la parcelle du point (même EGRID), puis le plus proche. */
export function pickBuilding(candidates: readonly Candidate[], parcelEgrid: string | null): Building | null {
  const picked = pickCandidate(candidates, parcelEgrid);
  return picked ? toBuilding(picked) : null;
}

/** Distance d'un point au segment [a, b]. */
function segmentDistance(p: [number, number], a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Douglas-Peucker sur une ligne ouverte : les deux extrémités restent. */
function simplifyLine(points: [number, number][], tolerance: number): [number, number][] {
  if (points.length <= 2) return points;
  let farthest = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const distance = segmentDistance(points[i], points[0], points[points.length - 1]);
    if (distance > farthest) {
      farthest = distance;
      index = i;
    }
  }
  if (farthest <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplifyLine(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplifyLine(points.slice(index), tolerance)];
}

/** Anneau fermé simplifié : coupé au sommet le plus loin du premier, chaque moitié simplifiée, au moins un triangle. */
function simplifyRing(ring: [number, number][], tolerance: number): [number, number][] {
  const closed = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  const open = closed ? ring.slice(0, -1) : ring;
  if (open.length < 4) return ring;
  let index = 1;
  for (let i = 1; i < open.length; i++) {
    if (Math.hypot(open[i][0] - open[0][0], open[i][1] - open[0][1]) > Math.hypot(open[index][0] - open[0][0], open[index][1] - open[0][1])) index = i;
  }
  const first = simplifyLine(open.slice(0, index + 1), tolerance);
  const second = simplifyLine([...open.slice(index), open[0]], tolerance);
  const simplified = [...first.slice(0, -1), ...second];
  return simplified.length >= 4 ? simplified : ring;
}

/** Contour simplifié à 0,5 m près si plus de 400 sommets, coordonnées arrondies au décimètre. */
export function simplifyRings(rings: [number, number][][]): [number, number][][] {
  const vertices = rings.reduce((sum, ring) => sum + ring.length, 0);
  const simplified = vertices > MAX_VERTICES ? rings.map((ring) => simplifyRing(ring, SIMPLIFY_TOLERANCE_M)) : rings;
  return simplified.map((ring) => ring.map(([east, north]) => [tenth(east), tenth(north)] as [number, number]));
}
