import assert from "node:assert/strict";
import { test } from "node:test";
import { brandColorError, cleanMarkLetters, contrastRatio, markLetters, markLettersFor, normalizeHex } from "./mark";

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

// Les cinq entreprises de la base locale.
const COMPANIES = [
  { id: "aps", name: "APS Concept Carrelage", mark_letters: null },
  { id: "fsc", name: "FS Chauffage et Sanitaire", mark_letters: null },
  { id: "fsp", name: "FS Plâtrerie et Peinture", mark_letters: null },
  { id: "ms", name: "MS Charpente et Couverture", mark_letters: null },
  { id: "u", name: "Uniform", mark_letters: null },
];

test("lettres du sceau : voisines, une initiale de plus quand deux entreprises auraient les mêmes", () => {
  const others = (id: string) => COMPANIES.filter((c) => c.id !== id).map((c) => ({ name: c.name, override: c.mark_letters }));
  assert.deepEqual(
    COMPANIES.map((c) => markLetters(c.name, c.mark_letters, others(c.id))),
    ["APS", "FSC", "FSP", "MS", "U"],
  );
  assert.deepEqual([...markLettersFor(COMPANIES).entries()], [
    ["aps", "APS"],
    ["fsc", "FSC"],
    ["fsp", "FSP"],
    ["ms", "MS"],
    ["u", "U"],
  ]);
  // Sans voisines : les lettres de v3.2.
  assert.equal(markLetters("FS Chauffage et Sanitaire"), "FS");
  assert.equal(markLetters("FS Chauffage et Sanitaire", null, []), "FS");
  // Des lettres choisies « FS » forcent l'autre en « FSC » et ne changent jamais.
  const chosen = markLettersFor([
    { id: "fsc", name: "FS Chauffage et Sanitaire", mark_letters: null },
    { id: "fsp", name: "FS Plâtrerie et Peinture", mark_letters: "FS" },
  ]);
  assert.deepEqual([chosen.get("fsc"), chosen.get("fsp")], ["FSC", "FS"]);
  // Collision persistante : les deux gardent « FSC » (le patron peut choisir).
  const twins = markLettersFor([
    { id: "a", name: "FS Chauffage", mark_letters: null },
    { id: "b", name: "FS Charpente", mark_letters: null },
    { id: "c", name: "FS Plâtrerie", mark_letters: null },
  ]);
  assert.deepEqual([...twins.values()], ["FSC", "FSC", "FSP"]);
  // Initiales : le mot significatif suivant ; aucun mot de plus : les lettres restent ; jamais plus de 4 caractères.
  assert.equal(markLetters("Menuiserie des Alpes et Forêts SA", null, [{ name: "Maçonnerie Alpine" }]), "MAF");
  assert.equal(markLetters("Atelier Bois", null, [{ name: "Atelier Béton" }]), "AB");
  assert.equal(markLetters("ABCD Toiture", null, [{ name: "ABCD Façades" }]), "ABCD");
  assert.equal(markLetters("L'Atelier du Bois Sàrl", null, [{ name: "Autre", override: "ab" }]), "AB");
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
