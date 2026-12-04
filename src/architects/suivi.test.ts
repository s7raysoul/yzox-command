import assert from "node:assert/strict";
import { test } from "node:test";
import { DUREE_MAX_RECHERCHE_MS } from "./coordonnees";
import { EN_FILE_RECENTE_MS, PHRASE_EN_COURS, SUIVI_MAX_MS, SUIVI_RATES_MAX, delaiDuSuivi, suiteDuSuivi } from "./suivi";

// Le suivi d'une recherche par la fiche : il s'espace et s'arrête toujours.

test("le suivi abandonne après la durée maximale d'une recherche plus une marge", () => {
  assert.ok(SUIVI_MAX_MS >= DUREE_MAX_RECHERCHE_MS + EN_FILE_RECENTE_MS);
  assert.equal(suiteDuSuivi({ depuisMs: SUIVI_MAX_MS - 1, ratesDeSuite: 0 }), "continuer");
  assert.equal(suiteDuSuivi({ depuisMs: SUIVI_MAX_MS, ratesDeSuite: 0 }), "ne-repond-pas");
});

test("le suivi abandonne après quelques réponses vides ou en erreur de suite", () => {
  assert.equal(suiteDuSuivi({ depuisMs: 10_000, ratesDeSuite: SUIVI_RATES_MAX - 1 }), "continuer");
  assert.equal(suiteDuSuivi({ depuisMs: 10_000, ratesDeSuite: SUIVI_RATES_MAX }), "ne-repond-pas");
});

test("les interrogations s'espacent : 3 s au début, puis plus lentement ; au plus quelques dizaines en tout", () => {
  assert.equal(delaiDuSuivi(0), 3_000);
  assert.ok(delaiDuSuivi(10) > delaiDuSuivi(3));
  assert.ok(delaiDuSuivi(30) >= 20_000);
  let t = 0;
  let n = 0;
  while (t < SUIVI_MAX_MS) t += delaiDuSuivi(n++);
  assert.ok(n <= 45, `${n} interrogations`);
  assert.ok(!PHRASE_EN_COURS.includes("30 secondes"));
});
