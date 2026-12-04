import assert from "node:assert/strict";
import { test } from "node:test";
import { lirePlafondSaisi } from "./reglages";

// Le champ du plafond (Réglages) : les écritures suisses d'un montant.

test("le plafond saisi : « 5 », « 12,50 », « 1'000 », « 5.- », « 0 » ; le reste est refusé", () => {
  assert.deepEqual(lirePlafondSaisi("5"), { usd: 5 });
  assert.deepEqual(lirePlafondSaisi("12,50"), { usd: 12.5 });
  assert.deepEqual(lirePlafondSaisi("1'000"), { usd: 1000 });
  assert.deepEqual(lirePlafondSaisi("1’000.-"), { usd: 1000 });
  assert.deepEqual(lirePlafondSaisi("5.-"), { usd: 5 });
  assert.deepEqual(lirePlafondSaisi("5,- $"), { usd: 5 });
  assert.deepEqual(lirePlafondSaisi("0"), { usd: 0 });
  for (const t of ["", "cinq", "-5", "5.555", "20000"]) assert.ok("error" in lirePlafondSaisi(t), t);
});
