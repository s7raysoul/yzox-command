import assert from "node:assert/strict";
import { test } from "node:test";
import { postesVus, resumeBordereau, texteFacon, texteReste } from "./bordereau";

const p = (unit_price: number | null, confidence: "haute" | "moyenne" | "faible" | null, edited = false) => ({
  row: 1, position: "281.1", designation: "Carrelage", context: null, quantity: 10, unit: "m2", matched_item_id: null, item_label: null,
  unit_price, total: unit_price === null ? null : unit_price * 10, confidence, note: null, edited,
});

test("le bordereau en nombres : avec un prix, sans prix, à vérifier (lecture faible jamais corrigée)", () => {
  const r = resumeBordereau(postesVus([p(10, "haute"), p(null, null), p(5, "faible"), p(7, "faible", true)]), 220);
  assert.deepEqual(r, { postes: 4, avecPrix: 3, bibliotheque: 0, sansPrix: 1, aVerifier: 1, total: 220 });
});

test("ce qui reste, avec les nombres de la lecture", () => {
  assert.equal(texteReste(5, 2), "5 prix et 2 pièces");
  assert.equal(texteReste(0, 1), "1 pièce");
  assert.equal(texteReste(0, 0), null);
  assert.equal(texteFacon("en_main"), "en main propre");
});

test("étape 6 : une attestation prête sans date est « à vérifier », jamais « manque » ; le geste du bordereau selon son état", async () => {
  const { etatAttestation, gesteBordereau } = await import("./bordereau");
  assert.equal(etatAttestation("prete_sans_date"), "a_verifier");
  assert.equal(etatAttestation("manque"), "manque");
  assert.match(gesteBordereau("a_choisir") ?? "", /Choisissez la série/);
  assert.match(gesteBordereau("non_remplissable", true) ?? "", /feuille de travail/);
  assert.match(gesteBordereau("non_remplissable") ?? "", /à la main/);
  assert.equal(gesteBordereau("chiffre"), null);
});

test("étape 9 : ce qui reste à faire dit aussi le passage de la lettre (G9)", async () => {
  const { texteReste } = await import("./bordereau");
  assert.equal(texteReste(2, 4, 1), "2 prix, 4 pièces et 1 passage dans la lettre");
  assert.equal(texteReste(0, 0, 2), "2 passages dans la lettre");
  assert.equal(texteReste(5, 2), "5 prix et 2 pièces");
  assert.equal(texteReste(0, 0, 0), null);
});

test("étape 14 (11) : « ajouter » pour un fichier, « déposer » gardé pour l'offre remise", async () => {
  const { gesteBordereau } = await import("./bordereau");
  assert.match(gesteBordereau("aucun_fichier") ?? "", /^Ajoutez la série de prix/);
  assert.match(gesteBordereau("a_relancer") ?? "", /^Ajoutez de nouveau/);
  assert.doesNotMatch(gesteBordereau("non_remplissable") ?? "", /déposez/i);
});

test("étape 14 : l'offre compte les passages de tous ses textes (« 6 passages à compléter »)", async () => {
  const { texteReste } = await import("./bordereau");
  const { passagesDeLOffre } = await import("@/offers/holes");
  const p = passagesDeLOffre({ cover_letter: "Nous avons [à compléter : x] et [à compléter : y].", approach: "[à compléter : méthode]", questions: ["[à compléter : q]"] });
  assert.equal(p.total, 4);
  assert.equal(texteReste(2, 0, p.total, "à compléter"), "2 prix et 4 passages à compléter");
  assert.equal(texteReste(0, 0, 1), "1 passage dans la lettre");
});
