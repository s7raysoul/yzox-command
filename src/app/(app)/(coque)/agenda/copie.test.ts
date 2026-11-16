import assert from "node:assert/strict";
import { test } from "node:test";
import { apresLeDelai } from "./copie";

// Abonnement au calendrier : « Lien copié » s'efface, le lien à copier à la main reste.

test("après le délai, « Lien copié » s'efface ; le champ de copie à la main reste", () => {
  assert.equal(apresLeDelai("toutes"), null);
  assert.equal(apresLeDelai("entreprise"), null);
  assert.equal(apresLeDelai("a_la_main"), "a_la_main");
  assert.equal(apresLeDelai(null), null);
});
