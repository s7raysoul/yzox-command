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

test("étape 9 : « qu'Essai Ergonome », « que Carrelage » (N18)", async () => {
  const { queNom } = await import("./mots");
  assert.equal(queNom("Essai Ergonome"), "qu'Essai Ergonome");
  assert.equal(queNom("Carrelage"), "que Carrelage");
});

// Relecture finale du lot 4 (point 10) : un appel d'offres gardé dont l'offre se rédige le dit, au lieu de « Aucune de vos
// entreprises n'est identifiée comme concernée ».
test("lot 4 : l'offre en cours de rédaction se dit avec le nom de l'entreprise", async () => {
  const { phraseEnRedaction } = await import("./mots");
  assert.equal(phraseEnRedaction(true, "MS Charpente"), "L'offre de MS Charpente est en cours de rédaction.");
  assert.equal(phraseEnRedaction(false, "Uniform"), "La lettre d'Uniform est en cours de rédaction.");
});

test("ce qui manque de la carte : une phrase qu'un patron comprend, sans « passages » (contrôle d'ensemble, G5)", async () => {
  const { ilManqueDeLaCarte } = await import("./mots");
  assert.equal(ilManqueDeLaCarte(["téléphone", "e-mail"], "Plâtrerie"), "Il manque le téléphone et l'e-mail de Plâtrerie.");
  assert.equal(ilManqueDeLaCarte(["téléphone", "téléphone"], "Plâtrerie"), "Il manque le téléphone de Plâtrerie.");
  assert.equal(ilManqueDeLaCarte(["raison sociale", "adresse", "signature"], "Uniform"), "Il manque la raison sociale, l'adresse et la signature d'Uniform.");
  assert.equal(ilManqueDeLaCarte([], "Carrelage"), "Il manque des informations de Carrelage.");
});
