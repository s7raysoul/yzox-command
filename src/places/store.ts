import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import type { Database, Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPublicDomain, pickCandidate, toBuilding, type ParcelFacts } from "./facts";
import { identifyBuildings, identifyParcel } from "./fetch";
import type { Building } from "./regbl-codes";

// Cache des faits publics d'un lieu (project_places, serveur) : lu par la fiche du lieu avec la session, rempli après la
// réponse (after) par la clé de service. La page n'attend jamais un service extérieur.

export const PLACE_TTL_DAYS = 90;
/** Un échec (service injoignable, délai dépassé) est retenté au plus tôt le lendemain. */
const ERROR_RETRY_DAYS = 1;
const DAY_MS = 86_400_000;
const MAX_PARCEL_CHARS = 90_000;

export type PlaceFacts = {
  parcel: ParcelFacts | null;
  building: Building | null;
  status: "ok" | "partiel" | "vide" | "erreur";
  fetchedAt: string;
  point: { east: number; north: number };
};

const STATUSES: readonly PlaceFacts["status"][] = ["ok", "partiel", "vide", "erreur"];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parcelle relue du cache : n° et contours présents, sinon ignorée. */
function readParcel(value: Json | null): ParcelFacts | null {
  if (!isObject(value) || typeof value.number !== "string" || !Array.isArray(value.rings)) return null;
  return {
    number: value.number,
    egrid: typeof value.egrid === "string" ? value.egrid : null,
    canton: typeof value.canton === "string" ? value.canton : "",
    rings: value.rings as [number, number][][],
    point: value.point === "batiment" ? "batiment" : "publie",
  };
}

/** Bâtiment relu du cache : EGID présent, sinon ignoré. */
function readBuilding(value: Json | null): Building | null {
  if (!isObject(value) || typeof value.egid !== "string") return null;
  return value as unknown as Building;
}

/** Lecture du cache par la session (RLS) ; null s'il n'existe pas. */
export async function readPlace(client: SupabaseClient<Database>, projectId: string): Promise<PlaceFacts | null> {
  const { data, error } = await client
    .from("project_places")
    .select("parcel, building, status, fetched_at, lv95_east, lv95_north")
    .eq("project_id", projectId)
    .maybeSingle();
  // Échec silencieux : sans cache lisible, la fiche s'affiche sans les sections du lieu.
  if (error || !data) return null;
  return {
    parcel: readParcel(data.parcel),
    building: readBuilding(data.building),
    status: STATUSES.includes(data.status as PlaceFacts["status"]) ? (data.status as PlaceFacts["status"]) : "erreur",
    fetchedAt: data.fetched_at,
    point: { east: data.lv95_east, north: data.lv95_north },
  };
}

/** À relire : absent, de plus de 90 jours, « erreur » de plus d'un jour, ou lu à d'autres coordonnées que celles du projet (collecte corrigée). */
export function placeIsStale(place: PlaceFacts | null, projectPoint: { east: number; north: number }, now: Date = new Date()): boolean {
  if (!place) return true;
  const age = now.getTime() - Date.parse(place.fetchedAt);
  if (!Number.isFinite(age) || age > PLACE_TTL_DAYS * DAY_MS) return true;
  if (place.status === "erreur" && age > ERROR_RETRY_DAYS * DAY_MS) return true;
  // Coordonnées gardées au décimètre près : un écart plus grand est une correction de la collecte.
  return Math.abs(place.point.east - projectPoint.east) > 0.05 || Math.abs(place.point.north - projectPoint.north) > 0.05;
}

// Lectures en cours dans cette instance du serveur : deux ouvertures simultanées de la même fiche n'en font qu'une.
const inFlight = new Set<string>();

/**
 * Planifie la lecture après la réponse (after de next/server) ; une seule par rendu. Ne bloque jamais la page. Renvoie false
 * sans rien planifier pour une requête de préchargement (en-têtes `Sec-Purpose` ou `Purpose` contenant « prefetch », lus par
 * la page avec headers() pendant le rendu, jamais dans le rappel d'after ; Next 16 masque `Next-Router-Prefetch` à headers(),
 * et le préchargement du routeur s'arrête au squelette de loading.tsx) ou si une lecture du même projet est déjà en cours
 * dans cette instance (ensemble en mémoire, vidé à la fin de refreshPlace).
 */
export function schedulePlaceRefresh(projectId: string, point: { east: number; north: number }, options: { prefetch: boolean }): boolean {
  if (options.prefetch || inFlight.has(projectId)) return false;
  inFlight.add(projectId);
  try {
    after(() => refreshPlace(projectId, point));
    return true;
  } catch (error) {
    // Hors d'une requête (aucun after possible) : rien n'est planifié, la prochaine ouverture réessaiera.
    inFlight.delete(projectId);
    console.error(`Lieu du projet ${projectId} : lecture non planifiée`, error instanceof Error ? error.message : error);
    return false;
  }
}

function placeStatus(parcel: ParcelFacts | null, building: Building | null, errors: string[]): PlaceFacts["status"] {
  if (errors.length > 0) return "erreur";
  if (parcel && building) return "ok";
  return parcel || building ? "partiel" : "vide";
}

/** Lecture des deux services (3 appels au plus), puis upsert dans project_places par la clé de service. Ne lève jamais. */
export async function refreshPlace(projectId: string, point: { east: number; north: number }): Promise<void> {
  try {
    const [parcelRead, buildingRead] = await Promise.all([identifyParcel(point.east, point.north), identifyBuildings(point.east, point.north)]);
    const errors: string[] = [];
    if (parcelRead.error) errors.push(`parcelle : ${parcelRead.error}`);
    if (buildingRead.error) errors.push(`registre : ${buildingRead.error}`);

    let parcel = parcelRead.parcel;
    const candidate = pickCandidate(buildingRead.buildings, parcel?.egrid ?? null);
    // Point publié sur le domaine public (une route) : la parcelle est celle du bâtiment trouvé, sinon aucune.
    if (parcel && isPublicDomain(parcel)) {
      parcel = null;
      if (candidate) {
        const atBuilding = await identifyParcel(candidate.east, candidate.north);
        if (atBuilding.error) errors.push(`parcelle : ${atBuilding.error}`);
        if (atBuilding.parcel && !isPublicDomain(atBuilding.parcel)) parcel = { ...atBuilding.parcel, point: "batiment" };
      }
    }
    // Contour trop lourd pour le cache (100 ko au plus, contrainte de la table) même simplifié : la vue aérienne seule.
    if (parcel && JSON.stringify(parcel).length > MAX_PARCEL_CHARS) parcel = null;
    const building = candidate ? toBuilding(candidate) : null;

    const { error } = await createAdminClient()
      .from("project_places")
      .upsert(
        {
          project_id: projectId,
          lv95_east: point.east,
          lv95_north: point.north,
          parcel: parcel as unknown as Json,
          building: building as unknown as Json,
          status: placeStatus(parcel, building, errors),
          errors: errors.slice(0, 5),
          fetched_at: new Date().toISOString(),
        },
        { onConflict: "project_id" },
      );
    if (error) console.error(`Lieu du projet ${projectId} : enregistrement impossible`, error.message);
  } catch (error) {
    console.error(`Lieu du projet ${projectId} : lecture impossible`, error instanceof Error ? error.message : error);
  } finally {
    inFlight.delete(projectId);
  }
}
