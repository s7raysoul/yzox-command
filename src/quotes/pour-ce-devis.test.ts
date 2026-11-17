import assert from "node:assert/strict";
import { test } from "node:test";
import { lirePourCeDevis } from "./pour-ce-devis";

test("pour ce devis : rabais, escompte, introduction, conditions, validité lus ; une clé absente ne change rien", () => {
  assert.deepEqual(
    lirePourCeDevis({ rabais: { sorte: "pourcent", valeur: "5 %" }, escompte: { pourcent: "2", jours: 10 }, introduction: "  Madame, Monsieur (Essai)  ", conditions: "", validiteJours: "60" }),
    { colonnes: { discount_kind: "pourcent", discount_value: 5, cash_discount_percent: 2, cash_discount_days: 10, intro_text: "Madame, Monsieur (Essai)", terms_text: null, validity_days: 60 } },
  );
  assert.deepEqual(lirePourCeDevis({}), { colonnes: {} });
  assert.deepEqual(lirePourCeDevis({ rabais: null, escompte: null, validiteJours: null }), {
    colonnes: { discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null, validity_days: null },
  });
  assert.deepEqual(lirePourCeDevis({ rabais: { sorte: "montant", valeur: "CHF 200.-" } }), { colonnes: { discount_kind: "montant", discount_value: 200 } });
});

test("pour ce devis : refus en clair", () => {
  assert.deepEqual(lirePourCeDevis({ rabais: { sorte: "pourcent", valeur: 150 } }), { error: "Un rabais ne dépasse pas 100 %." });
  assert.deepEqual(lirePourCeDevis({ rabais: { sorte: "pourcent", valeur: "" } }), { error: "Indiquez le rabais, par exemple 5 % ou CHF 200." });
  assert.deepEqual(lirePourCeDevis({ escompte: { pourcent: 12, jours: 10 } }), { error: "L'escompte va de 0.1 % à 10 %." });
  assert.deepEqual(lirePourCeDevis({ escompte: { pourcent: 2, jours: 0 } }), { error: "Le délai de l'escompte va de 1 à 90 jours." });
  assert.deepEqual(lirePourCeDevis({ validiteJours: 400 }), { error: "La validité va de 1 à 365 jours." });
  assert.deepEqual(lirePourCeDevis({ introduction: "x".repeat(2001) }), { error: "L'introduction est trop longue (2000 caractères au maximum)." });
});
