import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntrepriseConcernee } from "@/chantiers/rail";
import { avisPortee, entreprisesDuGeste, PORTEE, pourMessage, pourQui } from "./regle";

// La règle d'une décision, écrite à un seul endroit : par entreprise (décision du patron, 15.11.2026).

const e = (id: string, cochee: boolean, decision: EntrepriseConcernee["decision"] = null): EntrepriseConcernee => ({
  id,
  score: 3,
  pertinence: "tres_pertinent",
  active: true,
  cochee,
  objet: false,
  nonCochee: cochee ? null : "peu_pertinente",
  decision,
});
const LIGNE = { entreprisesChantier: [e("a", true), e("b", true), e("c", false), e("inconnue", true)] };
const CONNUES = new Set(["a", "b", "c"]);

test("entreprise choisie en haut : le geste vaut pour elle seule", () => {
  assert.equal(PORTEE, "entreprise");
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "b"), ["b"]);
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "b", "ecarter"), ["b"]);
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "b", "plus_tard"), ["b"]);
  // Pas cochée d'office (peu pertinente pour elle) : « Garder » demande pour qui ; l'écarter reste possible pour elle.
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "c"), []);
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "c", "ecarter"), ["c"]);
});

test("« Toutes » : garder pour les cochées ; écarter et plus tard pour tout le groupe", () => {
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, null), ["a", "b"]);
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, null, "ecarter"), ["a", "b", "c"]);
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, null, "plus_tard"), ["a", "b", "c"]);
  // Une entreprise qui garde déjà le chantier n'est pas gardée une seconde fois (sa lettre reste telle quelle).
  const dejaA = { entreprisesChantier: [e("a", true, "garder"), e("b", true)] };
  assert.deepEqual(entreprisesDuGeste(dejaA, CONNUES, null), ["b"]);
  const toutesGardees = { entreprisesChantier: [e("a", true, "garder"), e("b", true, "garder")] };
  assert.deepEqual(entreprisesDuGeste(toutesGardees, CONNUES, null), ["a", "b"]);
});

test("la portée vraie, dite par l'écran : « Pour <nom complet> », « pour <nom court> », « pour tout le groupe »", () => {
  assert.equal(pourQui("FS Sanitaire et Chauffage"), "Pour FS Sanitaire et Chauffage");
  assert.equal(pourQui(null), "Pour tout le groupe");
  assert.equal(pourMessage("Chauffage"), "pour Chauffage");
  assert.equal(pourMessage(null), "pour tout le groupe");
  assert.equal(avisPortee(null), "");
  assert.equal(avisPortee("Menuiserie"), " Le chantier reste à trier pour les autres entreprises.");
  assert.doesNotMatch(avisPortee("Menuiserie"), /toutes les entreprises du groupe/, "plus jamais « vaut pour toutes » avec une entreprise choisie");
  // L'ancienne règle reste lisible (tout le chantier).
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "b", "garder", "chantier"), ["a", "b"]);
});
