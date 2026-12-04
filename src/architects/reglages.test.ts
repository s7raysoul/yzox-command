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

test("une réservation pas soldée : « en cours » avant 20 minutes, « interrompue » après ; une ligne soldée garde son résultat", async () => {
  const { resultatAffiche, RESULTATS } = await import("./reglages");
  const maintenant = Date.parse("2026-12-04T12:00:00Z");
  assert.equal(resultatAffiche(null, "2026-12-04T11:50:00Z", maintenant), "en_cours");
  assert.equal(resultatAffiche(null, "2026-12-04T11:39:00Z", maintenant), "interrompue");
  assert.equal(resultatAffiche("trouve", "2026-12-04T10:00:00Z", maintenant), "trouve");
  assert.equal(RESULTATS.interrompue, "Interrompue (comptée au pire)");
});

test("le coût moyen constaté : les recherches soldées seulement (le dépensé moins les réservations en cours)", async () => {
  const { coutMoyenConstate } = await import("./reglages");
  assert.equal(coutMoyenConstate(null), null);
  assert.deepEqual(coutMoyenConstate({ budget_usd: 4, depense_usd: 2.82, reste_usd: 1.18, recherches: 29, en_cours: 1, en_cours_usd: 0.75 }), { usd: (2.82 - 0.75) / 28, n: 28 });
  assert.equal(coutMoyenConstate({ budget_usd: 4, depense_usd: 0.75, reste_usd: 3.25, recherches: 1, en_cours: 1, en_cours_usd: 0.75 }), null);
});
