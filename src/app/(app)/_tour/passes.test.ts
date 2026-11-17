import assert from "node:assert/strict";
import { test } from "node:test";
import { avecPasse, clePasses, clesAnciennes, lirePasses } from "./passes";

// Ergonome (lot 6), point 3 : les chantiers passés aujourd'hui sont gardés sur l'appareil, par jour et par choix d'entreprises.
test("passées du jour : une clé par jour et par choix ; une lecture qui ne casse jamais", () => {
  assert.equal(clePasses("2026-11-17", null), "tour:passes:2026-11-17:toutes");
  assert.equal(clePasses("2026-11-17", "A"), "tour:passes:2026-11-17:A");
  assert.deepEqual(lirePasses(null), []);
  assert.deepEqual(lirePasses(""), []);
  assert.deepEqual(lirePasses("pas du JSON"), []);
  assert.deepEqual(lirePasses('{"a":1}'), []);
  assert.deepEqual(lirePasses('["p:1", 2, "p:3"]'), ["p:1", "p:3"]);
});

test("passées du jour : sans doublon ; les jours d'avant s'effacent", () => {
  assert.deepEqual(avecPasse(["p:1"], "p:2"), ["p:1", "p:2"]);
  assert.deepEqual(avecPasse(["p:1"], "p:1"), ["p:1"]);
  assert.deepEqual(clesAnciennes(["tour:passes:2026-11-16:toutes", "tour:passes:2026-11-17:A", "autre"], "2026-11-17"), ["tour:passes:2026-11-16:toutes"]);
});
