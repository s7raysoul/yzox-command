import assert from "node:assert/strict";
import { test } from "node:test";
import { manquesDuSoumissionnaire, texteSoumissionnaire } from "./bidder";

// « Renseignements du soumissionnaire » (ménage des anciens écrans) : ce que le Word laisserait vide, dit en une ligne sur
// l'écran de l'offre, rangé par l'endroit où cela se complète. Valeurs d'essai.
const pleine = {
  address: "[Essai] Rue 1",
  phone: "026 000 00 00",
  email: "info@exemple.invalid",
  website: "exemple.invalid",
  signatory_name: "[Essai] Nom",
  signatory_role: null,
  uid_number: "CHE-000.000.000",
  contact_name: "[Essai] Interlocuteur",
  employees_count: 12,
  founded_year: 1990,
  insurance_rc: "[Essai] RC",
  certifications: "[Essai] ISO",
};

test("renseignements du soumissionnaire : rien ne manque, rien n'est dit", () => {
  assert.deepEqual(manquesDuSoumissionnaire(pleine), { carte: [], fiche: [] });
  assert.equal(texteSoumissionnaire(manquesDuSoumissionnaire(pleine), "de Charpente"), null);
});

test("renseignements du soumissionnaire : la carte d'abord (adresse, téléphone, e-mail, signataire), la fiche pour le reste", () => {
  const m = manquesDuSoumissionnaire({ ...pleine, phone: " ", signatory_name: null, uid_number: null, website: null, employees_count: null });
  assert.deepEqual(m, { carte: ["le téléphone", "le signataire"], fiche: ["le numéro IDE", "le site web", "l'effectif"] });
  assert.equal(texteSoumissionnaire(m, "de Charpente"), "Le Word les laisserait vides. Sur la carte de Charpente : le téléphone et le signataire. Sur sa fiche : le numéro IDE, le site web et l'effectif.");
  assert.equal(texteSoumissionnaire({ carte: [], fiche: ["l'assurance RC"] }, "de Charpente"), "Le Word le laisserait vide. Sur la fiche de Charpente : l'assurance RC.");
  // Le signataire compte comme la base : nom et fonction absents tous les deux.
  assert.deepEqual(manquesDuSoumissionnaire({ ...pleine, signatory_name: null, signatory_role: "Gérant" }).carte, []);
});
