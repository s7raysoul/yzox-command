import { formatCount } from "@/estimates/numbers";
import { lv95ToWgs84 } from "@/lib/swiss-coords";

// Dessin d'une parcelle (fiche du lieu) à partir de sa géométrie publique (MN95) : même centre et même échelle que la vue
// aérienne voisine (SiteThumb), nord en haut. Module pur, dessiné par components/ui/parcelle.tsx.

type Ring = [number, number][];

export type ParcelDrawing = {
  viewBox: string;
  path: string;
  width_m: number;
  height_m: number;
  area_m2: number;
  cotes: { bottom: { x1: number; x2: number; y: number; label: string }; right: { y1: number; y2: number; x: number; label: string } };
  point: { x: number; y: number };
};

// Distance entre le contour et ses cotes d'encombrement, en pixels.
const COTE_OFFSET = 14;
// Circonférence de la Terre à l'équateur (Web Mercator), en mètres.
const EARTH = 40_075_016.686;

/** Mètres par pixel d'une tuile web (256 px) au zoom donné, à cette latitude : 0,41 m au zoom 18 vers 46,5° N. */
export function metersPerPixel(zoom: number, lat: number) {
  return (EARTH * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom);
}

/** Anneau sans le point de fermeture répété. */
function openRing(ring: Ring) {
  const [first, last] = [ring[0], ring[ring.length - 1]];
  return ring.length > 1 && first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring;
}

/** Surface d'un anneau (formule de Gauss), sans signe. */
function ringArea(ring: Ring) {
  const points = openRing(ring);
  let twice = 0;
  for (let index = 0; index < points.length; index += 1) {
    const [x1, y1] = points[index];
    const [x2, y2] = points[(index + 1) % points.length];
    twice += x1 * y2 - x2 * y1;
  }
  return Math.abs(twice) / 2;
}

/** Point dans un anneau (rayon horizontal). */
function inside([x, y]: [number, number], ring: Ring) {
  const points = openRing(ring);
  let within = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index, index += 1) {
    const [xi, yi] = points[index];
    const [xj, yj] = points[previous];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** Surface remplie selon la règle evenodd : un anneau contenu dans un nombre impair d'autres est un trou (enclave). */
function parcelArea(rings: Ring[]) {
  return rings.reduce((sum, ring, index) => {
    const depth = rings.filter((other, otherIndex) => otherIndex !== index && ring.length > 0 && inside(ring[0], other)).length;
    return sum + (depth % 2 === 0 ? 1 : -1) * ringArea(ring);
  }, 0);
}

function bounds(rings: Ring[]) {
  const points = rings.flat();
  const easts = points.map(([east]) => east);
  const norths = points.map(([, north]) => north);
  return { minE: Math.min(...easts), maxE: Math.max(...easts), minN: Math.min(...norths), maxN: Math.max(...norths) };
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const meters = (value: number) => `${formatCount(Math.round(value))} m`;

/**
 * Même cadrage que la vue aérienne voisine : centre = point publié (`center`), échelle = résolution de la tuile
 * (`metersPerUnit`, 0,41 m par pixel au zoom 18 vers 46,5° N, vérifié). Nord en haut. Le chemin réunit tous les anneaux
 * (fill-rule evenodd : une enclave reste vide). Cotes d'encombrement tracées hors du contour, arrondies au mètre (« 55 m »).
 * area_m2 : surface du contour (formule de Gauss), arrondie au m² (Crissier : 962 m², vérifié).
 * Le SVG a une taille fixe en pixels (1 unité = 1 pixel de tuile = metersPerUnit mètres), centré sur le point publié dans un
 * cadre `overflow-hidden`, comme les tuiles de SiteThumb : le cadrage reste identique quelle que soit la largeur du cadre.
 */
export function parcelDrawing(
  rings: [number, number][][],
  options: { width: number; height: number; center: { east: number; north: number }; metersPerUnit: number },
): ParcelDrawing {
  const { width, height, center, metersPerUnit } = options;
  const shapes = rings.filter((ring) => ring.length >= 3);
  const x = (east: number) => round1(width / 2 + (east - center.east) / metersPerUnit);
  const y = (north: number) => round1(height / 2 - (north - center.north) / metersPerUnit);
  const path = shapes
    .map((ring) => `M${openRing(ring).map(([east, north]) => `${x(east)} ${y(north)}`).join("L")}Z`)
    .join("");
  const box = shapes.length > 0 ? bounds(shapes) : { minE: center.east, maxE: center.east, minN: center.north, maxN: center.north };
  const width_m = box.maxE - box.minE;
  const height_m = box.maxN - box.minN;
  return {
    viewBox: `0 0 ${width} ${height}`,
    path,
    width_m,
    height_m,
    area_m2: Math.round(parcelArea(shapes)),
    cotes: {
      bottom: { x1: x(box.minE), x2: x(box.maxE), y: round1(y(box.minN) + COTE_OFFSET), label: meters(width_m) },
      right: { y1: y(box.maxN), y2: y(box.minN), x: round1(x(box.maxE) + COTE_OFFSET), label: meters(height_m) },
    },
    point: { x: width / 2, y: height / 2 },
  };
}

type Frame = { width: number; height: number };
type Point = { east: number; north: number };

/**
 * La parcelle, centrée sur le point publié, tient-elle dans le cadre à ce zoom avec 20 % de marge (place des cotes) ? Le
 * dessin est centré sur le point publié : c'est l'écart au point, de part et d'autre, qui doit tenir.
 */
function fitsAt(rings: [number, number][][], frame: Frame, center: Point, zoom: number) {
  const points = rings.flat();
  if (points.length === 0) return true;
  const scale = metersPerPixel(zoom, lv95ToWgs84(center.east, center.north)?.lat ?? 46.5);
  const halfWidth = Math.max(...points.map(([east]) => Math.abs(east - center.east)));
  const halfHeight = Math.max(...points.map(([, north]) => Math.abs(north - center.north)));
  return 2 * halfWidth * 1.2 <= frame.width * scale && 2 * halfHeight * 1.2 <= frame.height * scale;
}

/** Zoom de la vue aérienne et du dessin : 18 (décision), sinon 17 puis 16 si l'encombrement plus 20 % ne tient pas dans le cadre au zoom 18. */
export function parcelZoom(rings: [number, number][][], frame: Frame, center: Point): 16 | 17 | 18 {
  for (const zoom of [18, 17] as const) if (fitsAt(rings, frame, center, zoom)) return zoom;
  return 16;
}

/**
 * Cotes d'encombrement à tracer : seulement si la parcelle tient dans le cadre au zoom choisi (toujours à 18 et 17, par
 * parcelZoom). Une très grande parcelle déborde même au zoom 16 (Bretigny, 48'506 m²) : ses cotes sortiraient du cadre,
 * coupées sans leurs extrémités ; la légende garde la surface.
 */
export function parcelCotes(rings: [number, number][][], frame: Frame, center: Point, zoom: 16 | 17 | 18): boolean {
  return fitsAt(rings, frame, center, zoom);
}
