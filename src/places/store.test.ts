import assert from "node:assert/strict";
import { test } from "node:test";
import { placeIsStale, schedulePlaceRefresh, type PlaceFacts } from "./store";

const POINT = { east: 2534100, north: 1156430 };
const NOW = new Date("2026-11-01T12:00:00Z");

function place(fields: Partial<PlaceFacts> = {}): PlaceFacts {
  return { parcel: null, building: null, status: "ok", fetchedAt: "2026-10-31T12:00:00Z", point: POINT, ...fields };
}

test("cache du lieu : à relire s'il manque, a plus de 90 jours, a échoué hier ou a été lu ailleurs", () => {
  assert.equal(placeIsStale(null, POINT, NOW), true);
  assert.equal(placeIsStale(place(), POINT, NOW), false);
  assert.equal(placeIsStale(place({ fetchedAt: "2026-08-04T12:00:00Z" }), POINT, NOW), false);
  assert.equal(placeIsStale(place({ fetchedAt: "2026-08-02T11:00:00Z" }), POINT, NOW), true);
  assert.equal(placeIsStale(place({ status: "vide", fetchedAt: "2026-09-01T12:00:00Z" }), POINT, NOW), false);
  // Un échec est retenté au plus tôt le lendemain.
  assert.equal(placeIsStale(place({ status: "erreur", fetchedAt: "2026-11-01T08:00:00Z" }), POINT, NOW), false);
  assert.equal(placeIsStale(place({ status: "erreur", fetchedAt: "2026-10-31T08:00:00Z" }), POINT, NOW), true);
  // Coordonnées corrigées par la collecte.
  assert.equal(placeIsStale(place(), { east: POINT.east + 12, north: POINT.north }, NOW), true);
  assert.equal(placeIsStale(place(), { east: POINT.east + 0.01, north: POINT.north }, NOW), false);
  assert.equal(placeIsStale(place({ fetchedAt: "pas une date" }), POINT, NOW), true);
});

test("lecture planifiée : jamais pour un préchargement", () => {
  assert.equal(schedulePlaceRefresh("652d474a-8fcb-4d47-ba48-d4ef72f960ee", POINT, { prefetch: true }), false);
});
