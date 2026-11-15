import assert from "node:assert/strict";
import { test } from "node:test";
import { NOM_APPLICATION } from "@/brand/nom";
import { identification } from "./http";

test("identification des collectes : le contact de COLLECTE_CONTACT entre parenthèses quand il est rempli, absent sinon", () => {
  const avertissements: string[] = [];
  const avertir = (m: string) => avertissements.push(m);
  assert.equal(identification(undefined, avertir), `${NOM_APPLICATION}/0.1 (veille interne)`);
  assert.equal(identification("   ", avertir), `${NOM_APPLICATION}/0.1 (veille interne)`);
  assert.equal(identification(" veille@exemple.invalid ", avertir), `${NOM_APPLICATION}/0.1 (veille interne ; contact : veille@exemple.invalid )`);
  assert.deepEqual(avertissements, []);
});

test("identification des collectes : une valeur qui ne tient pas dans un en-tête est ignorée en entier, avec un avertissement", () => {
  for (const faux of ["rené@exemple.invalid", "a@b.invalid\r\nX-Autre: 1", "(a@b.invalid)", "x".repeat(121)]) {
    const avertissements: string[] = [];
    assert.equal(identification(faux, (m) => avertissements.push(m)), `${NOM_APPLICATION}/0.1 (veille interne)`, faux);
    assert.equal(avertissements.length, 1, faux);
    // L'avertissement ne recopie pas la valeur (elle peut être une adresse personnelle).
    assert.doesNotMatch(avertissements[0], /rené|a@b/);
  }
});
