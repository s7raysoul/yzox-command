import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntrepriseConcernee } from "@/chantiers/rail";
import { avisPortee, entreprisesDuGeste, PORTEE } from "./regle";

// La règle d'une décision, écrite à un seul endroit : pour l'instant, tout le chantier.

const e = (id: string, cochee: boolean): EntrepriseConcernee => ({ id, score: 3, pertinence: "tres_pertinent", active: true, cochee, objet: false, nonCochee: cochee ? null : "peu_pertinente" });
const LIGNE = { entreprisesChantier: [e("a", true), e("b", true), e("c", false), e("inconnue", true)] };
const CONNUES = new Set(["a", "b", "c"]);

test("règle actuelle : une décision vaut pour toutes les entreprises cochées, même avec une entreprise choisie", () => {
  assert.equal(PORTEE, "chantier");
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, null), ["a", "b"]);
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "b"), ["a", "b"]);
  assert.equal(avisPortee(null), "");
  assert.equal(avisPortee("Menuiserie"), " La décision vaut pour toutes les entreprises du groupe.");
});

test("règle à venir (« garder pour elle seule ») : seulement l'entreprise choisie, et l'écran le dit", () => {
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "b", "entreprise"), ["b"]);
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "c", "entreprise"), []);
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, null, "entreprise"), ["a", "b"]);
  assert.match(avisPortee("Menuiserie", "entreprise"), /Pour Menuiserie seulement/);
});
