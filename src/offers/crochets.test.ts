import assert from "node:assert/strict";
import { test } from "node:test";
import { CROCHET_RESTANT, crochetsRestants, refusCrochets, textesQuiPartent } from "./crochets";

// Refus de dernier recours (lot 4) : aucun départ tant qu'un crochet reste dans ce qui part. Aucune exception.

test("crochets restants : les passages entre crochets, ou un crochet seul ; un texte de lettre ordinaire n'en a pas", () => {
  assert.deepEqual(crochetsRestants("Objet", "Meilleures salutations\n[Nom du signataire], [Fonction], [Téléphone]"), ["[Nom du signataire]", "[Fonction]", "[Téléphone]"]);
  assert.deepEqual(crochetsRestants("Écrivez-nous à [e-mail à compléter]."), ["[e-mail à compléter]"]);
  assert.deepEqual(crochetsRestants("[à compléter : téléphone]"), ["[à compléter : téléphone]"]);
  assert.deepEqual(crochetsRestants("Un crochet ouvert [sans fin", "et un ] seul"), ["[sans fin", "]"]);
  assert.deepEqual(crochetsRestants("Madame, Monsieur,\n\nNous avons vu votre projet (villa, 3 pièces).\n\nMeilleures salutations", null, undefined), []);
  assert.equal(CROCHET_RESTANT, "Il reste un passage entre crochets dans le texte : complétez-le ou retirez-le avant d'envoyer.");
});

test("ce qui part selon la façon de partir : l'e-mail, la lettre postale, les questions de l'offre ; rien pour un appel", () => {
  const content = { email_subject: "Objet", email_body: "Corps [Téléphone]", cover_letter: "Lettre", questions: ["Question ?"] };
  assert.deepEqual(textesQuiPartent("prise_de_contact", "email", content), ["Objet", "Corps [Téléphone]"]);
  assert.deepEqual(textesQuiPartent("prise_de_contact", "courrier", content), ["Lettre"]);
  assert.deepEqual(textesQuiPartent("prise_de_contact", "telephone", content), []);
  assert.deepEqual(textesQuiPartent("offre", null, content), ["Question ?"]);
  assert.equal(refusCrochets("prise_de_contact", "email", content), CROCHET_RESTANT);
  assert.equal(refusCrochets("prise_de_contact", "courrier", content), null, "la lettre postale n'a pas de crochet");
  assert.equal(refusCrochets("offre", null, { questions: ["Le délai [à confirmer] ?"] }), CROCHET_RESTANT);
});
