import assert from "node:assert/strict";
import { test } from "node:test";
import { motsDuPanneauGarder } from "./mots-garder";

// Vu au tour (17.11.2026) : « Oui, préparer l'offre » ouvrait « Garder Chêne-Bougeries pour », « Garder pour Charpente ».
test("garder : pour un appel d'offres, le panneau parle de préparer l'offre", () => {
  assert.deepEqual(motsDuPanneauGarder({ appelDOffres: true, lieu: "[Essai] Commune", coches: "Charpente" }), {
    titre: "Préparer l'offre pour [Essai] Commune : pour qui ?",
    bouton: "Préparer l'offre pour Charpente",
  });
  assert.equal(motsDuPanneauGarder({ appelDOffres: true, lieu: "[Essai] Commune", coches: null }).bouton, "Choisissez au moins une entreprise");
});

test("garder : pour une mise à l'enquête, « Garder … pour »", () => {
  assert.deepEqual(motsDuPanneauGarder({ appelDOffres: false, lieu: "[Essai] Commune", coches: "Chauffage et Plâtrerie" }), {
    titre: "Garder [Essai] Commune pour",
    bouton: "Garder pour Chauffage et Plâtrerie",
  });
});
