import assert from "node:assert/strict";
import { test } from "node:test";
import { displayPositions, quoteAmounts } from "./amounts";
import { quoteTotals, remiseDuDevis, type QuotePosition } from "./positions";

// Totaux avec rabais et escompte (deuxième vague) : une seule règle, celle de quoteTotals.

const ligne = (quantity: number, unit_price: number | null, option = false): QuotePosition => ({
  cfc: "281.6", designation: "Poste (Essai)", quantity, unit: "m2", matched_item_id: null, item_label: null, unit_price,
  total: unit_price === null ? null : Math.round(quantity * unit_price * 100) / 100, confidence: null, source: null, note: null, ...(option ? { option } : {}),
});
const MAQUETTE = [ligne(20, 103.6), ligne(8, 17.1)];

test("exemple de la maquette : 2'208.80, rabais 5 % −110.45, HT 2'098.35, TVA 169.95, TTC 2'268.30, escompte 2 % → 2'222.95", () => {
  const t = quoteTotals(MAQUETTE, new Set(), { rabais: { sorte: "pourcent", valeur: 5 }, escompte: { pourcent: 2, jours: 10 } });
  assert.deepEqual(t, {
    travaux: 2208.8,
    rabais: 110.45,
    net: 2098.35,
    vat: 169.95,
    gross: 2268.3,
    escompte: { pourcent: 2, jours: 10, montant: 45.35, apres: 2222.95 },
    missing: 0,
  });
});

test("sans remise : les mêmes totaux qu'avant la deuxième vague (travaux = HT, rien de plus)", () => {
  const t = quoteTotals(MAQUETTE);
  assert.deepEqual([t.travaux, t.rabais, t.net, t.vat, t.gross, t.escompte], [2208.8, 0, 2208.8, 178.9, 2387.7, null]);
  // TVA aux 5 centimes : 2'208.80 × 8.1 % = 178.9128 → 178.90.
});

test("rabais en montant (au centime, jamais plus que les travaux) ; rabais en pour cent aux 5 centimes", () => {
  assert.equal(quoteTotals(MAQUETTE, new Set(), { rabais: { sorte: "montant", valeur: 100.03 }, escompte: null }).net, 2108.77);
  assert.equal(quoteTotals(MAQUETTE, new Set(), { rabais: { sorte: "montant", valeur: 99999 }, escompte: null }).net, 0);
  // 3 % de 2'208.80 = 66.264 → 66.25.
  assert.equal(quoteTotals(MAQUETTE, new Set(), { rabais: { sorte: "pourcent", valeur: 3 }, escompte: null }).rabais, 66.25);
});

test("le rabais en pour cent porte aussi sur les options choisies par le client ; l'escompte ne change pas le TTC", () => {
  const avecOption = [...MAQUETTE, ligne(1, 200, true)];
  const base = quoteTotals(avecOption, new Set(), { rabais: { sorte: "pourcent", valeur: 5 }, escompte: null });
  const choisie = quoteTotals(avecOption, new Set([2]), { rabais: { sorte: "pourcent", valeur: 5 }, escompte: null });
  assert.equal(base.travaux, 2208.8);
  assert.deepEqual([choisie.travaux, choisie.rabais, choisie.net], [2408.8, 120.45, 2288.35]);
  const sans = quoteTotals(MAQUETTE, new Set(), { rabais: null, escompte: { pourcent: 2, jours: 10 } });
  assert.equal(sans.gross, quoteTotals(MAQUETTE).gross);
});

test("remise lue sur le devis : colonnes nulles, rien ; valeurs de la base en texte lues ; incomplètes, ignorées", () => {
  assert.deepEqual(remiseDuDevis({}), { rabais: null, escompte: null });
  assert.deepEqual(remiseDuDevis({ discount_kind: "pourcent", discount_value: "5", cash_discount_percent: 2, cash_discount_days: 10 }), {
    rabais: { sorte: "pourcent", valeur: 5 },
    escompte: { pourcent: 2, jours: 10 },
  });
  assert.deepEqual(remiseDuDevis({ discount_kind: "autre", discount_value: 5, cash_discount_percent: 2, cash_discount_days: null }), { rabais: null, escompte: null });
});

test("montants à l'écran : le rabais compte ; une version signée garde ses montants signés", () => {
  const devis = { version: 1, accepted_at: null, accepted_version: null, accepted_net: null, accepted_gross: null, outcome_amount: null, total: 2098.35, positions: MAQUETTE, discount_kind: "pourcent", discount_value: 5 };
  assert.deepEqual(quoteAmounts(devis), { net: 2098.35, gross: 2268.3, source: "devis" });
  const signe = { ...devis, accepted_at: "2026-11-10T10:00:00Z", accepted_version: 1, accepted_net: 2098.35, accepted_gross: 2268.3 };
  assert.deepEqual(quoteAmounts(signe), { net: 2098.35, gross: 2268.3, source: "accepte" });
  assert.equal(displayPositions(signe).length, 2);
});
