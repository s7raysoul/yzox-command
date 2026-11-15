import assert from "node:assert/strict";
import { test } from "node:test";
import { nomCourt } from "./nom-court";

test("le nom court de la fiche passe avant tout", () => {
  assert.equal(nomCourt({ name: "Uniform", short_name: "Menuiserie" }), "Menuiserie");
  assert.equal(nomCourt({ name: "APS Concept Carrelage", short_name: "  Carrelage " }), "Carrelage");
});

test("sans nom court : le premier mot du métier, sans sigle ni mot générique", () => {
  assert.equal(nomCourt({ name: "FS Chauffage et Sanitaire" }), "Chauffage");
  assert.equal(nomCourt({ name: "FS Plâtrerie et Peinture", short_name: null }), "Plâtrerie");
  assert.equal(nomCourt({ name: "MS Charpente et Couverture", short_name: "" }), "Charpente");
  assert.equal(nomCourt({ name: "APS Concept Carrelage", short_name: "   " }), "Carrelage");
});

test("un nom d'un seul mot reste tel quel, même en capitales", () => {
  assert.equal(nomCourt({ name: "Uniform" }), "Uniform");
  assert.equal(nomCourt({ name: "ABC" }), "ABC");
});

test("rien à déduire : le nom", () => {
  assert.equal(nomCourt({ name: "  SA Sàrl  " }), "SA Sàrl");
});
