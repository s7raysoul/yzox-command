import assert from "node:assert/strict";
import { test } from "node:test";
import { postesVus, resumeBordereau, texteFacon, texteReste } from "./bordereau";

const p = (unit_price: number | null, confidence: "haute" | "moyenne" | "faible" | null, edited = false) => ({
  row: 1, position: "281.1", designation: "Carrelage", context: null, quantity: 10, unit: "m2", matched_item_id: null, item_label: null,
  unit_price, total: unit_price === null ? null : unit_price * 10, confidence, note: null, edited,
});

test("le bordereau en nombres : avec un prix, sans prix, à vérifier (lecture faible jamais corrigée)", () => {
  const r = resumeBordereau(postesVus([p(10, "haute"), p(null, null), p(5, "faible"), p(7, "faible", true)]), 220);
  assert.deepEqual(r, { postes: 4, avecPrix: 3, sansPrix: 1, aVerifier: 1, total: 220 });
});

test("ce qui reste, avec les nombres de la lecture", () => {
  assert.equal(texteReste(5, 2), "5 prix et 2 pièces");
  assert.equal(texteReste(0, 1), "1 pièce");
  assert.equal(texteReste(0, 0), null);
  assert.equal(texteFacon("en_main"), "en main propre");
});
