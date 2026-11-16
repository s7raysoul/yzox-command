import assert from "node:assert/strict";
import { test } from "node:test";
import { SYSTEM_PROMPT, companyProfile } from "./draft";

// La consigne de rédaction (décision du patron du 16.11.2026, « Oui, change la consigne ») : ses quatre changements, rien
// d'autre ; aucun appel au service d'IA ici.

test("profil envoyé à l'IA : le corps de métier en clair, tiré des libellés CFC", () => {
  const profil = companyProfile({ name: "Essai (essai)", cfc_codes: ["281.6", "282.4"] } as never);
  assert.match(profil, /^Codes CFC : 281\.6, 282\.4$/m);
  assert.match(profil, /^Corps de métier : (?!non renseigné).+$/m);
  assert.match(companyProfile({ name: "Essai (essai)", cfc_codes: [] } as never), /^Corps de métier : non renseigné$/m);
});

test("consigne : pas de signature dans l'e-mail, des paragraphes, les libellés exacts des passages à compléter", () => {
  assert.match(SYSTEM_PROMPT, /Sans signature ni coordonnées de l'entreprise .* le bloc de signature est ajouté automatiquement sous l'e-mail\./);
  assert.match(SYSTEM_PROMPT, /la formule d'appel seule sur sa ligne, puis des paragraphes séparés par une ligne vide, puis la formule de politesse seule/);
  // Des libellés que la base relie à la carte partout hors de l'objet (20261116190000) : remplis dès que la carte l'est.
  for (const libelle of ["raison sociale", "localité de l'entreprise", "signataire", "fonction du signataire"]) {
    assert.ok(SYSTEM_PROMPT.includes(`[à compléter : ${libelle}]`), libelle);
  }
  // Tour 9 : jamais le téléphone, l'e-mail ni l'adresse de l'entreprise dans le texte (ils sont sous la signature et dans
  // l'en-tête) : la consigne ne propose plus leurs libellés ; la localité reste permise dans une phrase de présentation.
  for (const libelle of ["adresse de l'entreprise", "téléphone de l'entreprise", "e-mail de l'entreprise"]) assert.ok(!SYSTEM_PROMPT.includes(`[à compléter : ${libelle}]`), libelle);
  assert.match(SYSTEM_PROMPT, /Jamais le téléphone, l'e-mail ni l'adresse de l'entreprise dans email_body ni dans cover_letter, pas même dans une phrase/);
  assert.match(SYSTEM_PROMPT, /ils sont sous la signature de l'e-mail et dans l'en-tête de la lettre/);
  assert.match(SYSTEM_PROMPT, /La localité de l'entreprise peut figurer dans une phrase de présentation \(« entreprise basée à Bulle »\)/);
  assert.match(SYSTEM_PROMPT, /un seul renseignement par crochet ; jamais « \[Téléphone\] », « \[Nom du signataire\] » ni « \[Nom, fonction, téléphone – à compléter\] »/);
  // Tour 8 : la lettre postale non plus n'a ni en-tête, ni coordonnées, ni signature (elles viennent de la fiche) ; une
  // coordonnée seulement si une phrase doit vraiment la citer ; plus de phrase « coordonnées attendues » qui la contredise.
  assert.match(SYSTEM_PROMPT, /Ni email_body ni cover_letter n'ont d'en-tête, de coordonnées de l'entreprise ni de signature dans leur texte : l'en-tête et la signature viennent de la fiche de l'entreprise\./);
  assert.match(SYSTEM_PROMPT, /Si une phrase cite la raison sociale, la localité, le signataire ou sa fonction/);
  assert.doesNotMatch(SYSTEM_PROMPT, /coordonnées de l'entreprise sont attendues/);
  assert.match(SYSTEM_PROMPT, /formule de politesse\), et rien sous la formule de politesse\./);
  // Le reste ne change pas : pas de prix, pas d'invention.
  assert.match(SYSTEM_PROMPT, /Ne mentionne aucun prix, rabais ni montant d'offre/);
});

test("aide-mémoire pour l'appel : écrit dans la même rédaction, jamais envoyé ; une lettre d'avant n'en a pas", async () => {
  const { aideMemoireDe } = await import("./draft");
  const { textesQuiPartent } = await import("./crochets");
  assert.match(SYSTEM_PROMPT, /aide_memoire : aide-mémoire pour appeler .* jamais envoyé : points : trois points courts/);
  // Tour 11 : il se dit à voix haute : jamais de crochet dedans, « notre entreprise » quand le nom manque.
  assert.match(SYSTEM_PROMPT, /L'aide-mémoire se dit à voix haute : jamais de crochet ni de passage à compléter dedans ; si le nom de l'entreprise manque, dis « notre entreprise »\./);
  const content = { email_subject: "Objet", email_body: "Texte", cover_letter: "Lettre", aide_memoire: { points: [" Qui nous sommes. ", "Pourquoi ce chantier.", "Ce que nous proposons.", ""], question: "Pouvons-nous passer voir le chantier ?" } };
  assert.deepEqual(aideMemoireDe(content), { points: ["Qui nous sommes.", "Pourquoi ce chantier.", "Ce que nous proposons."], question: "Pouvons-nous passer voir le chantier ?" });
  assert.equal(aideMemoireDe({ email_body: "Lettre d'avant" }), null);
  assert.equal(aideMemoireDe({ aide_memoire: { points: [], question: "" } }), null, "une offre");
  // Jamais dans ce qui part, quelle que soit la façon de partir.
  for (const canal of ["email", "courrier", "telephone"]) assert.ok(!textesQuiPartent("prise_de_contact", canal, content as never).some((t) => t.includes("Pourquoi ce chantier")), canal);
});

test("consigne (décision du patron du 16.11.2026) : l'IA ne parle pas des pièces jointes, elle écrit seulement le trou, sur une ligne à part", () => {
  const phrase = "Ne parle pas des pièces jointes : écris seulement, sur une ligne à part, [à compléter : pièces jointes à l'offre].";
  assert.equal(SYSTEM_PROMPT.split(phrase).length - 1, 1, "une fois, dans les règles de l'offre");
  assert.ok(SYSTEM_PROMPT.indexOf(phrase) > SYSTEM_PROMPT.indexOf("Pour une OFFRE") && SYSTEM_PROMPT.indexOf(phrase) < SYSTEM_PROMPT.indexOf("Pour une PRISE DE CONTACT"));
});

test("aide-mémoire (tour 8) : à la première personne, des phrases à dire, sans numéro de dossier ni référence administrative", () => {
  assert.match(SYSTEM_PROMPT, /à la première personne du pluriel \(« Nous sommes… »\) et faciles à dire à voix haute, sans numéro de dossier ni référence administrative/);
});
