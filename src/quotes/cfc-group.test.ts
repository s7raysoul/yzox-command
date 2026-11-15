import assert from "node:assert/strict";
import { test } from "node:test";
import { cfcGroup } from "./cfc-group";

test("devis : un poste de faux-plafonds reste sous « Faux-plafonds », quel que soit le sous-code de matériau", () => {
  for (const code of ["283", "283.0", "283.1", "283.2", "283.3", "283.4", "283.41", "283.5"]) {
    assert.deepEqual(cfcGroup(code), { code: "283", label: "Faux-plafonds" }, code);
  }
});

test("devis : les autres groupes ne bougent pas", () => {
  assert.deepEqual(cfcGroup("281.6"), { code: "281.6", label: "Carrelage (sols)" });
  assert.deepEqual(cfcGroup("281.1"), { code: "281", label: "Chapes et revêtements de sol" });
  assert.deepEqual(cfcGroup("214.1"), { code: "214", label: "Charpente" });
  assert.deepEqual(cfcGroup("225.4"), { code: "225.4", label: "Revêtements coupe-feu" });
  assert.deepEqual(cfcGroup("999.1"), { code: "999", label: null });
});

test("devis : un poste de pierre naturelle reste rangé comme avant (281.4 sous 281, 282.2 sous CFC 282)", () => {
  assert.deepEqual(cfcGroup("281.4"), { code: "281", label: "Chapes et revêtements de sol" });
  assert.deepEqual(cfcGroup("281.41"), { code: "281", label: "Chapes et revêtements de sol" });
  assert.deepEqual(cfcGroup("282.2"), { code: "282", label: null });
  assert.deepEqual(cfcGroup("282.4"), { code: "282.4", label: "Faïence et carrelage mural" });
});
