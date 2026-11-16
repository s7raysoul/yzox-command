import assert from "node:assert/strict";
import { test } from "node:test";
import { CROCHET_ESSAI, crochetDansLaSignature, crochetRestant, crochetsRestants, ecritsDeLaRelance, refusCrochets, refusDesCrochets, textesQuiPartent } from "./crochets";

// Refus de dernier recours (lot 4) : aucun départ tant qu'un passage à compléter reste dans ce qui part (la règle de la base,
// 20261116190000), ni la marque « [Essai] ». Le message cite le crochet trouvé.

test("crochets restants : la règle de la base (tout crochet, sauf [ ], […], [sic], [1], un lien) plus « [Essai] »", () => {
  assert.deepEqual(crochetsRestants("Objet", "Meilleures salutations\n[Nom du signataire], [Fonction], [Téléphone]"), ["[Nom du signataire]", "[Fonction]", "[Téléphone]"]);
  assert.deepEqual(crochetsRestants("Écrivez-nous à [e-mail à compléter]."), ["[e-mail à compléter]"]);
  assert.deepEqual(crochetsRestants("[à compléter : téléphone]"), ["[à compléter : téléphone]"]);
  assert.deepEqual(crochetsRestants("Un crochet ouvert [sans fin", "et un ] seul"), ["[sans fin"], "un « ] » seul ne compte pas, comme dans la base");
  // Point 10 : vérifié sur la base locale (content_holes, 20261116190000) avec les mêmes textes : « [sans fin et un ] » est un
  // seul passage, un « ] » seul n'en est jamais un, et le refus ne le compte pas non plus.
  assert.deepEqual(crochetsRestants("Un crochet ouvert [sans fin et un ] seul, puis ] encore"), ["[sans fin et un ]"]);
  assert.equal(refusDesCrochets(["Merci ] fin"]), null);
  assert.deepEqual(crochetsRestants("Coupure […], [...], [sic], [ sic! ], renvois [1] et [2, 3] et [4–6], vide [ ] et [], seul [", "Voir [le plan](https://exemple.invalid/plan)."), []);
  assert.deepEqual(crochetsRestants("[Essai] Objet", "[1"), ["[Essai]", "[1"], "« [Essai] » retient le départ ; « [1 » sans fin compte");
  assert.deepEqual(crochetsRestants("Madame, Monsieur,\n\nNous avons vu votre projet (villa, 3 pièces).\n\nMeilleures salutations", null, undefined), []);
});

test("ce qui part selon la façon de partir : l'e-mail, la lettre postale, les questions de l'offre ; rien pour un appel", () => {
  const content = { email_subject: "Objet", email_body: "Corps [Téléphone]", cover_letter: "Lettre", questions: ["Question ?"] };
  assert.deepEqual(textesQuiPartent("prise_de_contact", "email", content), ["Objet", "Corps [Téléphone]"]);
  assert.deepEqual(textesQuiPartent("prise_de_contact", "courrier", content), ["Lettre"]);
  assert.deepEqual(textesQuiPartent("prise_de_contact", "telephone", content), []);
  assert.deepEqual(textesQuiPartent("offre", null, content), ["Question ?"]);
  assert.equal(refusCrochets("prise_de_contact", "email", content), crochetRestant("[Téléphone]"));
  assert.equal(refusCrochets("prise_de_contact", "courrier", content), null, "la lettre postale n'a pas de crochet");
  assert.equal(refusCrochets("offre", null, { questions: ["Le délai [à confirmer] ?"] }), crochetRestant("[à confirmer]"));
});

test("le message cite le crochet trouvé et dit où corriger : le texte écrit, ou la signature de la fiche", () => {
  assert.equal(refusDesCrochets(["Objet", "Lot : [Lot 3]"], null), "Il reste « [Lot 3] » dans le texte : complétez-le ou retirez les crochets.");
  assert.equal(refusDesCrochets(["Objet", "Texte"], "Jean Essai\n[Fonction]"), "Il reste « [Fonction] » dans la signature de l'entreprise : corrigez la carte de l'entreprise.");
  assert.equal(crochetDansLaSignature("[Fonction]"), "Il reste « [Fonction] » dans la signature de l'entreprise : corrigez la carte de l'entreprise.");
  assert.equal(refusDesCrochets(["Objet", "Texte"], null), null);
  const long = `[${"x".repeat(150)}]`;
  assert.equal(refusDesCrochets([long]), `Il reste « [${"x".repeat(58)}… » dans le texte : complétez-le ou retirez les crochets.`);
});

test("C1 : « [lien d'acceptation] » n'est retiré du contrôle que pour une relance de devis ; dans une relance de lettre, il retient le départ", () => {
  assert.deepEqual(ecritsDeLaRelance("Relance", "Pour accepter : [lien d'acceptation]\nMerci", "[lien d'acceptation]"), ["Relance", "Pour accepter : \nMerci"]);
  assert.equal(refusDesCrochets(ecritsDeLaRelance("Relance", "Pour accepter : [lien d'acceptation]", "[lien d'acceptation]"), null), null);
  assert.equal(refusDesCrochets(ecritsDeLaRelance("Relance", "Voici le lien : [lien d'acceptation]", null), null), crochetRestant("[lien d'acceptation]"));
  assert.equal(refusDesCrochets(ecritsDeLaRelance("Relance", "Bonjour [Nom]", "[lien d'acceptation]"), null), crochetRestant("[Nom]"));
});

test("la marque [Essai] : jamais d'exception, la phrase dit que c'est une lettre d'essai", () => {
  assert.equal(refusDesCrochets(["[Essai] Objet", "Texte"]), CROCHET_ESSAI);
  assert.equal(refusDesCrochets(["Objet", "Texte [Téléphone] et [ essai ]"]), CROCHET_ESSAI);
  assert.equal(refusDesCrochets(["Objet", "Texte"], "[Essai] Entreprise"), CROCHET_ESSAI);
  assert.equal(CROCHET_ESSAI, "Ce texte porte la marque [Essai] : une lettre d'essai ne part pas.");
});

test("comme la base : « [\uFEFF] » (espace insécable de largeur nulle) compte comme un passage (rel6, cr)", () => {
  assert.deepEqual(crochetsRestants("[\uFEFF]"), ["[\uFEFF]"]);
  assert.deepEqual(crochetsRestants("[ ]", "[\u00A0]", "[\t]"), []);
});
