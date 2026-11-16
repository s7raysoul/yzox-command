import assert from "node:assert/strict";
import { test } from "node:test";
import { finAuMot, notesUniques, preremplirPassage } from "./passages";

test("la fin du contexte est coupée à un mot entier", () => {
  assert.equal(finAuMot("Notre entreprise est établie à", 90), "Notre entreprise est établie à");
  assert.equal(finAuMot("ns d'agréer, Madame, Monsieur, nos salutations distinguées.", 90), "…d'agréer, Madame, Monsieur, nos salutations distinguées.");
  assert.equal(finAuMot("Madame, Monsieur, nous avons pris connaissance de la mise à l'enquête de la villa", 20), "…de la villa");
  assert.ok(!finAuMot("abcdefghij klmnopqrstuvwxyz mot", 12).startsWith("…z"));
});

test("un passage double : ce que la carte sait se préremplit, le reste se dit", () => {
  assert.deepEqual(preremplirPassage("localité de base, années d'activité", { localite: "Fribourg" }), { valeur: "Fribourg, ", reste: ["années d'activité"] });
  assert.equal(preremplirPassage("localité de base, années d'activité", {}), null);
  assert.equal(preremplirPassage("localité", { localite: "Fribourg" }), null);
  assert.deepEqual(preremplirPassage("téléphone et e-mail", { telephone: "021 000 00 00", email: "a@b.ch" }), { valeur: "021 000 00 00, a@b.ch", reste: [] });
});

test("les notes à vérifier, sans répétition", () => {
  assert.deepEqual(notesUniques(["Vérifier la date.", "vérifier la date", " ", "Autre"]), ["Vérifier la date.", "Autre"]);
});
