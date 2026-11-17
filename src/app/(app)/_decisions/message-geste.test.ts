import assert from "node:assert/strict";
import { test } from "node:test";
import { JUSQU_AU_GESTE_SUIVANT, optionsDuMessage, textePasse } from "./message-geste";

// Vu au tour (17.11.2026) : le message avec « Annuler » partait en 8 s, pendant qu'on lisait la carte suivante.
test("message : dans le tour, un message avec « Annuler » reste jusqu'au geste suivant", () => {
  const annuler = () => undefined;
  assert.deepEqual(optionsDuMessage({ annuler }, true), { annuler, duree: JUSQU_AU_GESTE_SUIVANT, partAuToucher: false });
  // Le plus long minuteur possible : au-delà, le navigateur le ramènerait à zéro et le message partirait tout de suite.
  assert.equal(JUSQU_AU_GESTE_SUIVANT, 2147483647);
});

test("message : ailleurs, la règle du kit ; un message sans « Annuler » garde la sienne", () => {
  const annuler = () => undefined;
  assert.deepEqual(optionsDuMessage({ annuler }, false), { annuler });
  assert.deepEqual(optionsDuMessage({ duree: 8000 }, true), { duree: 8000 });
  assert.equal(optionsDuMessage(undefined, true), undefined);
});

test("message : « Passer » le dit, et remplace le message d'avant", () => {
  assert.equal(textePasse("[Essai] Borex"), "[Essai] Borex passé : il reviendra au prochain tour.");
});
