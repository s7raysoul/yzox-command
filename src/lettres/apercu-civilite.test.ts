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

// Dernier tour du lot 4 (point 6) : une lettre déjà partie garde la civilité du départ, comme le PDF qui la réimprime.
test("lot 4 : une lettre partie se montre avec la civilité du départ, pas celle choisie aujourd'hui", async () => {
  const { apercuAvecCivilite } = await import("./apercu-civilite");
  const texte = "Madame, Monsieur,\n\nNous serions heureux de vous proposer nos services.\n\nVeuillez agréer, Madame, Monsieur, nos salutations distinguées.";
  // « Claire Dupont » avec « Madame » choisie : la règle d'avant ne savait pas écrire « Madame Dupont, ».
  const aPartir = apercuAvecCivilite(texte, { recipient_name: "Claire Dupont", recipient_civilite: "madame", sent_at: null }, []);
  const partie = apercuAvecCivilite(texte, { recipient_name: "Claire Dupont", recipient_civilite: "madame", sent_at: "2026-11-05T09:00:00Z" }, []);
  assert.match(aPartir, /^Madame Dupont,/);
  assert.equal(partie, avecLaCivilite(texte, "Claire Dupont", "madame", [], { choixDuPatron: false }));
  assert.match(partie, /^Madame, Monsieur,/);
});
