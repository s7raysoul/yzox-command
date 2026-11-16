import assert from "node:assert/strict";
import { test } from "node:test";
import { deNom } from "./mots";

test("« La carte d'Uniform », « La carte de Carrelage »", () => {
  assert.equal(deNom("Uniform"), "d'Uniform");
  assert.equal(deNom("Essai"), "d'Essai");
  assert.equal(deNom("Carrelage"), "de Carrelage");
  assert.equal(deNom("MS Charpente"), "de MS Charpente");
});
