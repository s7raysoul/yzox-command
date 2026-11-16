import assert from "node:assert/strict";
import { test } from "node:test";
import { phraseSousLaSignature, texteCarteEnregistree } from "./textes";

test("la carte enregistrée : élision, et seulement ce que le bloc de signature porte vraiment (N5)", () => {
  const pleine = { phone: "021 000 00 00", email: "a@b.ch", signatory_name: "Jean Dupont", signatory_role: "Gérant" };
  // Sans signature écrite : le bloc ne porte jamais l'e-mail.
  assert.equal(
    texteCarteEnregistree("d'Uniform", null, pleine),
    "Carte d'Uniform enregistrée : ses lettres seront signées avec. Le signataire, sa fonction et le téléphone sont sous la signature.",
  );
  assert.equal(texteCarteEnregistree("de Chauffage", "la fonction", pleine), "Carte de Chauffage enregistrée. Il manque encore la fonction.");
  // Une signature écrite à la main : ce qu'elle contient, e-mail compris.
  assert.equal(phraseSousLaSignature(pleine, "Jean Dupont\na@b.ch"), "Le signataire et l'e-mail sont sous la signature.");
  assert.equal(phraseSousLaSignature({}, null), "");
});

test("étape 14 (14) : par la poste, le téléphone est dans l'en-tête, pas sous la signature", async () => {
  const { phraseSousLaSignature } = await import("./textes");
  const v = { signatory_name: "Prénom Essai", signatory_role: "Gérant", phone: "000 000 00 01", email: "a@b.ch" };
  assert.equal(phraseSousLaSignature(v, null, "courrier"), "Le signataire et sa fonction signent la lettre ; le téléphone et l'e-mail sont dans l'en-tête.");
  assert.equal(phraseSousLaSignature(v, null), "Le signataire, sa fonction et le téléphone sont sous la signature.");
});
