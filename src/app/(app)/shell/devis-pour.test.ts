import assert from "node:assert/strict";
import { test } from "node:test";
import { entreprisesDesDevis } from "./devis-pour";

// Recherche rapide : avec une entreprise choisie, ses devis seulement (comme Chercher).

test("les devis de l'entreprise choisie seulement ; le sigle tapé restreint encore", () => {
  assert.equal(entreprisesDesDevis(null, null), null);
  assert.deepEqual(entreprisesDesDevis(["e1", "e2"], null), ["e1", "e2"]);
  assert.deepEqual(entreprisesDesDevis(null, "e1"), ["e1"]);
  assert.deepEqual(entreprisesDesDevis(["e1", "e2"], "e2"), ["e2"]);
  // « MS 2026-001 » tapé alors que Carrelage est choisie : aucun devis (jamais celui d'une autre entreprise).
  assert.deepEqual(entreprisesDesDevis(["e1"], "e3"), []);
});
