import assert from "node:assert/strict";
import { test } from "node:test";
import { avecLaCivilite } from "@/contacts/mise-en-page";

// Étape 14 : l'aperçu « telle qu'elle partira » de l'écran de la lettre passe par avecLaCivilite (lettre/[companyId]/page.tsx).
test("étape 14 : l'aperçu montre « Madame Dupont, » quand « Madame » est choisie", () => {
  const texte = "Madame, Monsieur,\n\nNous serions heureux de vous proposer nos services.\n\nVeuillez agréer, Madame, Monsieur, nos salutations distinguées.";
  const vu = avecLaCivilite(texte, "Claire Dupont", "madame", []);
  assert.match(vu, /^Madame Dupont,/);
  assert.equal(avecLaCivilite(texte, "Claire Dupont", null, []).startsWith("Madame, Monsieur,"), true);
});
