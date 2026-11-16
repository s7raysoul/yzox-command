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

test("la signature en double : la fin du texte reprend le bloc de signature", async () => {
  const { signatureEnDouble } = await import("./passages");
  const bloc = "Jean Exemple\nGérant\nExemple Sàrl\n021 000 00 00";
  assert.equal(signatureEnDouble("Avec nos salutations distinguées. Jean Exemple, Gérant, 021 000 00 00", bloc), true);
  assert.equal(signatureEnDouble("Avec nos salutations distinguées,\n\nJean Exemple\nGérant", bloc), true);
  assert.equal(signatureEnDouble("Avec nos salutations distinguées,", bloc), false);
  // Le nom seul, dans le texte (« Jean Exemple vous propose… ») : pas une signature.
  assert.equal(signatureEnDouble("Jean Exemple vous propose une visite. Avec nos salutations distinguées,", bloc), false);
});
