// Lecture de place_nearby pour la page du chantier (lectures.ts). Le panneau « Autour, ce mois-ci » de l'ancienne fiche
// (LieuAutour), qui n'était plus affiché, est parti au ménage (lot 8).

// Dossiers au même point montrés au plus (place_nearby les renvoie tous, du plus récent au plus ancien).
const MAX_SAME_SPOT = 3;

export type Nearby = { within: number; relevant: number; sameSpot: { id: string; publishedOn: string | null }[] };

/** Réponse de place_nearby (jsonb) ; null sans coordonnées ou si elle est illisible. */
export function readNearby(value: unknown): Nearby | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as { within_1km?: unknown; relevant_1km?: unknown; same_spot?: unknown };
  const spots = Array.isArray(row.same_spot) ? row.same_spot : [];
  return {
    within: Number(row.within_1km ?? 0) || 0,
    relevant: Number(row.relevant_1km ?? 0) || 0,
    sameSpot: spots
      .filter((s): s is { id: string; published_on?: unknown } => typeof s === "object" && s !== null && typeof (s as { id?: unknown }).id === "string")
      .slice(0, MAX_SAME_SPOT)
      .map((s) => ({ id: s.id, publishedOn: typeof s.published_on === "string" ? s.published_on : null })),
  };
}
