import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntrepriseConcernee } from "@/chantiers/rail";
import { avisPortee, entreprisesDuGeste, optionsDuGeste, PORTEE, pourMessage, pourQui, resteADecider, texteLaissees } from "./regle";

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
  // Toutes les entreprises : le mot de la question du tour et du panneau (dernier passage à l'écran du tour).
  assert.equal(pourMessage(null, 5), "pour vos 5 entreprises");
  assert.equal(pourMessage("Chauffage", 5), "pour Chauffage");
  assert.equal(avisPortee(null), "");
  assert.equal(avisPortee("Menuiserie"), " Le chantier reste à trier pour les autres entreprises.");
  assert.doesNotMatch(avisPortee("Menuiserie"), /toutes les entreprises du groupe/, "plus jamais « vaut pour toutes » avec une entreprise choisie");
  // L'ancienne règle reste lisible (tout le chantier).
  assert.deepEqual(entreprisesDuGeste(LIGNE, CONNUES, "b", "garder", "chantier"), ["a", "b"]);
});

test("lot 13 : « Écarter » ou « Plus tard » en « Toutes » laisse la décision d'une entreprise qui a déjà décidé", () => {
  const d = (entreprise: string | null, decision: "garder" | "ecarter" | "plus_tard") => ({ entreprise, decision, cochees: [], jusquAu: null, auPermis: false, decideLe: null, geste: null, revenu: false, motif: null, precision: null });
  const partielle = { entreprisesChantier: LIGNE.entreprisesChantier, decisions: [d("a", "garder"), d("c", "plus_tard")] };
  assert.deepEqual(entreprisesDuGeste(partielle, CONNUES, null, "ecarter"), ["b"]);
  assert.deepEqual(entreprisesDuGeste(partielle, CONNUES, null, "plus_tard"), ["b"]);
  // Toutes ont décidé : aucun geste de tri (jamais de repli silencieux qui remplacerait leurs décisions).
  const toutes = { entreprisesChantier: LIGNE.entreprisesChantier, decisions: [d("a", "garder"), d("b", "ecarter"), d("c", "plus_tard")] };
  assert.deepEqual(entreprisesDuGeste(toutes, CONNUES, null, "ecarter"), []);
  assert.deepEqual(entreprisesDuGeste(toutes, CONNUES, null, "plus_tard"), []);
  assert.equal(resteADecider(toutes, CONNUES, null), false);
  assert.equal(resteADecider(partielle, CONNUES, null), true);
  assert.equal(resteADecider(toutes, CONNUES, "b"), true, "entreprise choisie : son geste à elle");
});

test("geste sans écraser : le message dit les entreprises laissées parce qu'elles avaient déjà décidé", () => {
  assert.equal(texteLaissees("Gardé", "Plâtrerie", "Chauffage", false), "Gardé pour Plâtrerie ; Chauffage avait déjà décidé");
  assert.equal(texteLaissees("Écarté", "Plâtrerie", "Chauffage et Menuiserie", true), "Écarté pour Plâtrerie ; Chauffage et Menuiserie avaient déjà décidé");
  assert.equal(texteLaissees("Plus tard", "", "Chauffage", false), "Rien n'a changé : Chauffage avait déjà décidé");
  assert.equal(texteLaissees("Gardé", "Plâtrerie", "", false), null);
});

test("options d'un geste : « Toutes » sans écraser ; une entreprise choisie avec la vue que la ligne montrait (revenu : nulle)", () => {
  const d = (entreprise: string, decision: "garder" | "ecarter" | "plus_tard", revenu = false) => ({ entreprise, decision, cochees: [], jusquAu: null, auPermis: false, decideLe: null, geste: null, revenu, motif: null, precision: null });
  assert.deepEqual(optionsDuGeste(LIGNE, null), { sansEcraser: true });
  assert.deepEqual(optionsDuGeste({ ...LIGNE, decisions: [] }, "a"), { sansEcraser: false, vue: { entreprise: "a", decision: null } });
  assert.deepEqual(optionsDuGeste({ ...LIGNE, decisions: [d("a", "ecarter")] }, "a"), { sansEcraser: false, vue: { entreprise: "a", decision: "ecarter" } });
  assert.deepEqual(optionsDuGeste({ ...LIGNE, decisions: [d("a", "plus_tard", true)] }, "a"), { sansEcraser: false, vue: { entreprise: "a", decision: null } });
  // La vue ne porte que sur la seule entreprise du geste : un « Garder pour » qui en coche d'autres part sans écraser.
  assert.deepEqual(optionsDuGeste(LIGNE, "a", ["a"]), { sansEcraser: false, vue: { entreprise: "a", decision: null } });
  assert.deepEqual(optionsDuGeste(LIGNE, "a", ["a", "b"]), { sansEcraser: true });
  assert.deepEqual(optionsDuGeste(LIGNE, "a", ["b"]), { sansEcraser: true });
});

// Ergonome (lot 6), point 5 : dans le tour, avec « Toutes », « Oui » garde d'un appui pour les entreprises que la question nomme.
test("garder : panneau « pour qui » ou un seul appui", async () => {
  const { garderSansPanneau } = await import("./regle");
  // Partout ailleurs, « Toutes » avec des notes : le panneau (la règle du lot 13, inchangée).
  assert.equal(garderSansPanneau({ modeTour: false, idEntrepriseChoisie: null, aDesNotes: true, cochees: ["A"] }), false);
  // Dans le tour : un appui pour les cochées d'avance (notées 4 ou 5) ; personne de nommé : le panneau.
  assert.equal(garderSansPanneau({ modeTour: true, idEntrepriseChoisie: null, aDesNotes: true, cochees: ["A", "B"] }), true);
  assert.equal(garderSansPanneau({ modeTour: true, idEntrepriseChoisie: null, aDesNotes: true, cochees: [] }), false);
  // Une entreprise choisie, ou pas de notes : un appui quand la base la coche, comme avant.
  assert.equal(garderSansPanneau({ modeTour: false, idEntrepriseChoisie: "A", aDesNotes: true, cochees: ["A"] }), true);
  assert.equal(garderSansPanneau({ modeTour: false, idEntrepriseChoisie: "A", aDesNotes: true, cochees: [] }), false);
  assert.equal(garderSansPanneau({ modeTour: false, idEntrepriseChoisie: null, aDesNotes: false, cochees: ["A"] }), true);
});
