import type { AreaMark } from "@/map/territory";
import type { TuplePoint } from "./points";

/** Chantiers placés sur la carte, en tuples pour alléger la page (points.ts) ; marques de communes et de cantons. */
export type MapData = { points: TuplePoint[]; communes: AreaMark[]; cantons: AreaMark[] };

/** Localité de base de l'entreprise choisie et son rayon d'intervention. */
export type MapBase = { lat: number; lon: number; label: string; radiusKm: number | null };

/** `?autour=` : projet au centre, cercle de 1 km, zoom 15. */
export type MapFocus = { lat: number; lon: number };
