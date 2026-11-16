import assert from "node:assert/strict";
import { test } from "node:test";
import { repartition, texteAnnuler, texteRestants, texteSeuil } from "./ecarter-sous-note";

// Le panneau « Écarter les avis notés 2 ou moins… » dit le seuil et la répartition avec les mots du patron.

test("le seuil se dit « notés 2 ou moins » (sous 3), « notés 0 » (sous 1)", () => {
  assert.deepEqual([1, 2, 3, 5].map(texteSeuil), ["notés 0", "notés 1 ou moins", "notés 2 ou moins", "notés 4 ou moins"]);
});

test("la répartition par note : dans l'ordre des notes, sans les notes vides, « 1 noté » au singulier", () => {
  assert.equal(repartition({ "2": 19, "0": 387, "1": 248 }), "387 notés 0, 248 notés 1, 19 notés 2");
  assert.equal(repartition({ "0": 0, "1": 1 }), "1 noté 1");
});

test("Écartés : combien d'avis encore écartés par le geste, et « Annuler » dit ce qu'il défera", () => {
  assert.equal(texteRestants({ n: 654, restants: 654 }), "654 avis");
  assert.equal(texteRestants({ n: 654, restants: 640 }), "640 avis encore écartés sur 654");
  assert.equal(texteAnnuler(640), "Annuler : remettre 640 avis à trier");
});

test("le panneau dit comment annuler avant le geste", async () => {
  const { TEXTE_ANNULER_ECART } = await import("./ecarter-sous-note");
  assert.match(TEXTE_ANNULER_ECART, /20 secondes/);
  assert.match(TEXTE_ANNULER_ECART, /Autres listes › Écartés/);
});
