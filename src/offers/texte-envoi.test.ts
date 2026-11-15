import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_EN_COURS, envoiNonConfirme, sansEnvoiEnSuspens } from "./texte-envoi";

test("envoi non confirmé : seulement une offre « envoyée » qui garde la marque ; elle n'est pas relancée", () => {
  assert.equal(envoiNonConfirme({ status: "envoye", send_error: ENVOI_EN_COURS }), true);
  assert.equal(envoiNonConfirme({ status: "envoye", send_error: null }), false);
  assert.equal(envoiNonConfirme({ status: "envoye", send_error: "boîte pleine" }), false, "une erreur d'envoi n'est pas la marque");
  assert.equal(envoiNonConfirme({ status: "pret", send_error: ENVOI_EN_COURS }), false);
  const envois = [
    { id: "a", send_error: null },
    { id: "b", send_error: ENVOI_EN_COURS },
    { id: "c", send_error: "ancienne erreur" },
  ];
  assert.deepEqual(
    sansEnvoiEnSuspens(envois).map((d) => d.id),
    ["a", "c"],
  );
});
