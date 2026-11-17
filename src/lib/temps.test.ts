import assert from "node:assert/strict";
import { test } from "node:test";
import { echeance } from "./temps";

const TODAY = "2026-11-02";

test("echeance : aucune, passé, jour, semaine (1 à 7 jours), loin (plus de 7)", () => {
  assert.equal(echeance(null, TODAY), "aucune");
  assert.equal(echeance(undefined, TODAY), "aucune");
  assert.equal(echeance("", TODAY), "aucune");
  assert.equal(echeance("2026-11-01", TODAY), "passe");
  assert.equal(echeance("2026-11-02", TODAY), "jour");
  assert.equal(echeance("2026-11-03", TODAY), "semaine");
  assert.equal(echeance("2026-11-09", TODAY), "semaine");
  assert.equal(echeance("2026-11-10", TODAY), "loin");
});

test("echeance d'un instant : le jour de Zurich, pas celui d'UTC", () => {
  // 23 h 30 à Zurich (heure d'hiver, UTC+1) : encore aujourd'hui.
  assert.equal(echeance("2026-11-02T22:30:00Z", TODAY), "jour");
  // 0 h 30 le lendemain à Zurich : demain.
  assert.equal(echeance("2026-11-02T23:30:00Z", TODAY), "semaine");
  assert.equal(echeance("2026-11-01T22:59:00Z", TODAY), "passe");
});
