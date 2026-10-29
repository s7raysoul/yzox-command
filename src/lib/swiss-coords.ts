// Emprise de la Suisse en coordonnées MN95 (LV95) : au-delà, la coordonnée est une erreur de saisie.
const LV95_BOUNDS = { minEast: 2_480_000, maxEast: 2_840_000, minNorth: 1_070_000, maxNorth: 1_300_000 };

export function isInSwitzerland(east: number, north: number) {
  return (
    east >= LV95_BOUNDS.minEast && east <= LV95_BOUNDS.maxEast && north >= LV95_BOUNDS.minNorth && north <= LV95_BOUNDS.maxNorth
  );
}

/**
 * MN95 → WGS84 avec les formules approchées de swisstopo (précision métrique),
 * les mêmes que les fonctions SQL lv95_to_lat / lv95_to_lon. Null hors de Suisse.
 */
export function lv95ToWgs84(east: number, north: number): { lat: number; lon: number } | null {
  if (!isInSwitzerland(east, north)) return null;
  const y = (east - 2_600_000) / 1_000_000;
  const x = (north - 1_200_000) / 1_000_000;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x * x * x;
  return { lat: (lat * 100) / 36, lon: (lon * 100) / 36 };
}
