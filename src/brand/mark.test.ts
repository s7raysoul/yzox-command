import assert from "node:assert/strict";
import { test } from "node:test";
import { brandColorError, cleanMarkLetters, contrastRatio, markLetters, normalizeHex } from "./mark";

test("lettres du sceau : premier mot en capitales, sinon initiales des mots significatifs", () => {
  assert.equal(markLetters("MS Charpente et Couverture"), "MS");
  assert.equal(markLetters("FS Chauffage et Sanitaire"), "FS");
  assert.equal(markLetters("Uniform"), "U");
  assert.equal(markLetters("APS Concept Carrelage"), "APS");
  assert.equal(markLetters("FS Plâtrerie et Peinture"), "FS");
  assert.equal(markLetters("L'Atelier du Bois Sàrl"), "AB");
});

test("lettres du sceau : celles choisies l'emportent si elles sont valables, toujours 1 à 4 caractères", () => {
  assert.equal(markLetters("MS Charpente et Couverture", "MSC"), "MSC");
  assert.equal(markLetters("MS Charpente et Couverture", "msc"), "MSC");
  assert.equal(markLetters("MS Charpente et Couverture", "TROP LONG"), "MS");
  assert.equal(markLetters("MS Charpente et Couverture", ""), "MS");
  assert.equal(markLetters("Menuiserie des Alpes SA"), "MA");
  assert.equal(markLetters("SA"), "S");
  assert.equal(cleanMarkLetters(" ab "), "AB");
  assert.equal(cleanMarkLetters("A-B"), null);
});

test("couleur : écriture #RRGGBB en majuscules", () => {
  assert.equal(normalizeHex("#1d6b64"), "#1D6B64");
  assert.equal(normalizeHex("1d6b64"), "#1D6B64");
  assert.equal(normalizeHex("#abc"), "#AABBCC");
  assert.equal(normalizeHex("bleu"), null);
  assert.equal(normalizeHex(null), null);
});

test("couleur : contraste WCAG et couleur trop claire pour un texte blanc", () => {
  assert.ok(contrastRatio("#FFFFFF", "#17191C") > 17);
  assert.equal(Math.round(contrastRatio("#000000", "#FFFFFF")), 21);
  assert.equal(brandColorError("#1D6B64"), null);
  assert.equal(brandColorError("#FFCE1F"), "Cette couleur est trop claire pour un texte blanc : choisissez une teinte plus foncée.");
  assert.notEqual(brandColorError("pas une couleur"), null);
});
