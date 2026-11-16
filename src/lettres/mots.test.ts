import assert from "node:assert/strict";
import { test } from "node:test";
import { deNom } from "./mots";

test("« La carte d'Uniform », « La carte de Carrelage »", () => {
  assert.equal(deNom("Uniform"), "d'Uniform");
  assert.equal(deNom("Essai"), "d'Essai");
  assert.equal(deNom("Carrelage"), "de Carrelage");
  assert.equal(deNom("MS Charpente"), "de MS Charpente");
});

test("« Lettre d'Uniform », « Lettre de Carrelage » avec le nom à part", async () => {
  const { prepositionDe } = await import("./mots");
  assert.equal(prepositionDe("Uniform SA"), "d'");
  assert.equal(prepositionDe("Carrelage Sàrl"), "de ");
});
