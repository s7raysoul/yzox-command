import { lv95ToWgs84 } from "@/lib/swiss-coords";

// Calculs de la vue aérienne du kit v4 (VueAerienne, page d'un chantier). Module pur. Les mêmes calculs vivent encore dans
// l'ancienne SiteThumb, que la page du client garde telle quelle : on ne la touche pas.

/** Orthophoto SWISSIMAGE de swisstopo en projection web (WMTS, comme le fond de /carte), libre avec la mention « © swisstopo ». */
export const TUILES = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857";
export const TUILE = 256;

/**
 * Des coordonnées dont on peut tirer des tuiles : deux nombres finis, latitude d'au plus 85° (la projection web s'arrête à
 * 85,05°), longitude d'au plus 180°. Sinon, des adresses de tuiles NaN ou Infinity. Même garde que l'ancienne SiteThumb.
 */
export function lieuValide(lat: number | null | undefined, lon: number | null | undefined): boolean {
  return typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180;
}

/** Position en pixels globaux Web Mercator (EPSG:3857) : le monde mesure 256 × 2^zoom pixels de côté. */
export function pixelMercator(lat: number, lon: number, zoom: number) {
  const monde = TUILE * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * monde, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * monde };
}

/**
 * Le nord des coordonnées suisses (MN95) au point, en degrés, compté dans le sens des aiguilles d'une montre depuis le nord
 * de la vue aérienne : 0 à Berne, environ −0,9 à Genève. La parcelle, dessinée nord MN95 en haut, tourne de cet angle pour
 * se poser exactement sur la photo (à 50 m du point, un degré décale le contour de près d'un mètre).
 */
export function nordSuisse(point: { east: number; north: number }): number {
  const a = lv95ToWgs84(point.east, point.north);
  const b = lv95ToWgs84(point.east, point.north + 100);
  if (!a || !b) return 0;
  return (Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI;
}
