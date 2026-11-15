import assert from "node:assert/strict";
import { test } from "node:test";
import { NOM_APPLICATION } from "@/brand/nom";
import { identification } from "./http";

test("identification des collectes : le contact de COLLECTE_CONTACT entre parenthèses quand il est rempli, absent sinon", () => {
  assert.equal(identification(undefined), `${NOM_APPLICATION}/0.1 (veille interne)`);
  assert.equal(identification("   "), `${NOM_APPLICATION}/0.1 (veille interne)`);
  assert.equal(identification("veille@exemple.invalid"), `${NOM_APPLICATION}/0.1 (veille interne ; contact : veille@exemple.invalid )`);
  // Ni retour à la ligne (un en-tête HTTP n'en accepte pas), ni parenthèse qui fermerait trop tôt, ni longueur sans fin.
  assert.equal(identification("a@b.invalid\r\nX-Autre: 1"), `${NOM_APPLICATION}/0.1 (veille interne ; contact : a@b.invalidX-Autre: 1 )`);
  assert.equal(identification("(a@b.invalid)"), `${NOM_APPLICATION}/0.1 (veille interne ; contact : a@b.invalid )`);
  assert.ok(identification("x".repeat(500)).includes(`contact : ${"x".repeat(120)} )`));
});
