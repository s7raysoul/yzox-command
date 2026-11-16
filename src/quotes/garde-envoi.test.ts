import assert from "node:assert/strict";
import { test } from "node:test";
import { DEVIS_SIGNE, estSigne, postesSansPrix, refusDeLaBase, refusPrixManquant } from "./garde-envoi";

const poste = (designation: string, unit_price: number | null, option = false) => ({
  cfc: null, designation, quantity: 2, unit: "m2", matched_item_id: null, item_label: null, unit_price, total: null, confidence: null, source: null, note: null, ...(option ? { option } : {}),
});

test("prix manquant : le refus nomme le poste, une option (toujours chiffrée) ne compte pas", () => {
  const positions = [poste("Plinthe carrelée", 17.1), poste("Carrelage extérieur de balcon", null), poste("Option (Essai)", 10, true)];
  assert.deepEqual(postesSansPrix(positions), [{ poste: 1, designation: "Carrelage extérieur de balcon" }]);
  assert.deepEqual(refusPrixManquant(positions), {
    error: "Le poste « Carrelage extérieur de balcon » n'a pas de prix : donnez le prix, retirez le poste ou faites-en une option avant d'envoyer le devis. Rien n'est parti.",
    postesSansPrix: [{ poste: 1, designation: "Carrelage extérieur de balcon" }],
  });
});

test("prix manquant : plusieurs postes, les trois premiers nommés ; tout chiffré, aucun refus", () => {
  const r = refusPrixManquant([poste("A", null), poste("B", null), poste("C", null), poste("D", null)]);
  assert.equal(r?.error, "4 postes n'ont pas de prix (« A », « B », « C », …) : donnez le prix, retirez le poste ou faites-en une option avant d'envoyer le devis. Rien n'est parti.");
  assert.equal(r?.postesSansPrix.length, 4);
  assert.equal(refusPrixManquant([poste("A", 1)]), null);
  assert.equal(refusPrixManquant([]), null);
});

test("devis signé et refus de la base reconnus à leur code", () => {
  assert.equal(estSigne({ accepted_at: "2026-11-10T10:00:00Z" }), true);
  assert.equal(estSigne({ accepted_at: null }), false);
  assert.equal(refusDeLaBase({ code: "YZ010" }), DEVIS_SIGNE);
  assert.match(refusDeLaBase({ code: "YZ012" }) ?? "", /n'a pas de prix/);
  assert.equal(refusDeLaBase({ code: "23505" }), null);
  assert.equal(refusDeLaBase(null), null);
});
