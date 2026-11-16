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

test("le refus dit où corriger : le texte écrit, ou la signature de la fiche ; le repère du lien d'acceptation d'un devis n'en est pas un", async () => {
  const { CROCHET_SIGNATURE, ecritsDeLaRelance, refusDesCrochets } = await import("./crochets");
  assert.equal(refusDesCrochets(["Objet", "Texte [Téléphone]"], "Jean Essai\nDirecteur"), CROCHET_RESTANT);
  assert.equal(refusDesCrochets(["Objet", "Texte"], "Jean Essai\n[Fonction]"), CROCHET_SIGNATURE);
  assert.equal(CROCHET_SIGNATURE, "Il reste un passage entre crochets dans la signature de l'entreprise : corrigez la carte de l'entreprise.");
  assert.equal(refusDesCrochets(["Objet", "Texte"], null), null);
  assert.deepEqual(ecritsDeLaRelance("Relance", "Pour accepter : [lien d'acceptation]\nMerci"), ["Relance", "Pour accepter : \nMerci"]);
  assert.equal(refusDesCrochets(ecritsDeLaRelance("Relance", "Pour accepter : [lien d'acceptation]"), null), null);
  assert.equal(refusDesCrochets(ecritsDeLaRelance("Relance", "Bonjour [Nom]"), null), CROCHET_RESTANT);
});

test("la marque [Essai] : jamais d'exception, la phrase dit que c'est une lettre d'essai", async () => {
  const { CROCHET_ESSAI, refusDesCrochets } = await import("./crochets");
  assert.equal(refusDesCrochets(["[Essai] Objet", "Texte"]), CROCHET_ESSAI);
  assert.equal(refusDesCrochets(["Objet", "Texte [Téléphone] et [ essai ]"]), CROCHET_ESSAI);
  assert.equal(refusDesCrochets(["Objet", "Texte"], "[Essai] Entreprise"), CROCHET_ESSAI);
  assert.equal(CROCHET_ESSAI, "Ce texte porte la marque [Essai] : une lettre d'essai ne part pas.");
});
