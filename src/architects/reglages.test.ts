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
  assert.deepEqual(coutMoyenConstate({ budget_usd: 4, depense_usd: 2.82, reste_usd: 1.18, recherches: 29, recherches_session: 0, recherches_sans_ia: 0, en_cours: 1, en_cours_usd: 0.75 }), { usd: (2.82 - 0.75) / 28, n: 28 });
  assert.equal(coutMoyenConstate({ budget_usd: 4, depense_usd: 0.75, reste_usd: 3.25, recherches: 1, recherches_session: 0, recherches_sans_ia: 0, en_cours: 1, en_cours_usd: 0.75 }), null);
});

test("retourVersUneFiche : seulement « /architectes/<uuid> », jamais une adresse libre", async () => {
  const { retourVersUneFiche } = await import("./reglages");
  assert.equal(retourVersUneFiche("/architectes/0b0e2a54-3d2f-4c1e-9a7b-1c2d3e4f5a6b"), "/architectes/0b0e2a54-3d2f-4c1e-9a7b-1c2d3e4f5a6b");
  for (const v of ["https://exemple.invalid/x", "//exemple.invalid", "/architectes/0b0e2a54-3d2f-4c1e-9a7b-1c2d3e4f5a6b?x=1", "/architectes", "/parametres", "javascript:alert(1)", null, 3]) assert.equal(retourVersUneFiche(v), null, String(v));
});

test("phraseDesDollars : la raison des dollars et un repère vrai, sans promettre un nombre de recherches", async () => {
  const { phraseDesDollars } = await import("./reglages");
  const sans = phraseDesDollars(0.75, null);
  assert.match(sans, /facturée en dollars/);
  assert.match(sans, /0,75 \$/);
  assert.match(sans, /0,07 \$ en moyenne \(28 fiches pour 2,08 \$\)/);
  assert.match(phraseDesDollars(0.75, { usd: 0.0812, n: 5 }), /ce mois, une recherche a coûté 0,08 \$ en moyenne/);
});
