import assert from "node:assert/strict";
import { test } from "node:test";
import { referenceEnClair } from "./reference-en-clair";

// Le sigle reste (on le lit sur les avis), et l'on dit ce que c'est.

test("le numéro officiel garde son sigle et dit ce que c'est", () => {
  assert.equal(referenceEnClair("vd_camac", { label: "N° CAMAC", value: "197823" }), "N° de dossier (CAMAC) 197823");
  assert.equal(referenceEnClair("ne_sitn", { label: "N° SATAC", value: "116330" }), "N° de dossier (SATAC) 116330");
  assert.equal(referenceEnClair("simap", { label: "N° simap", value: "45343" }), "N° simap (marchés publics) 45343");
  assert.equal(referenceEnClair("autre", { label: "N° X", value: "1" }), "N° X 1");
  assert.equal(referenceEnClair("simap", null), null);
});
