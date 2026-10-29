/** Projet placé sur la carte, en tableau compact pour alléger la page : id, titre, commune, canton, type, lat, lon, score. */
export type MapProject = [
  id: string,
  title: string,
  commune: string | null,
  canton: string,
  kind: string,
  lat: number,
  lon: number,
  score: number | null,
];

/** Localité de base de l'entreprise choisie et son rayon d'intervention. */
export type MapBase = { lat: number; lon: number; label: string; radiusKm: number | null };
