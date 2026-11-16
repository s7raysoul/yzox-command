import assert from "node:assert/strict";
import { test } from "node:test";
import { texteCarteEnregistree } from "./textes";

test("la carte enregistrée : élision, et « sous la signature » seulement quand c'est vrai", () => {
  const pleine = { phone: "021 000 00 00", email: "a@b.ch", signatory_name: "Jean Dupont" };
  assert.equal(texteCarteEnregistree("d'Uniform", null, pleine), "Carte d'Uniform enregistrée : ses lettres seront signées avec. Téléphone, e-mail et signataire sont sous la signature.");
  assert.equal(texteCarteEnregistree("de Chauffage", null, { ...pleine, email: " " }), "Carte de Chauffage enregistrée : ses lettres seront signées avec.");
  assert.equal(texteCarteEnregistree("de Chauffage", "la fonction", pleine), "Carte de Chauffage enregistrée. Il manque encore la fonction.");
});
