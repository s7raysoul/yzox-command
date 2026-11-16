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
  for (const libelle of ["raison sociale", "adresse de l'entreprise", "localité de l'entreprise", "téléphone de l'entreprise", "e-mail de l'entreprise", "signataire", "fonction du signataire"]) {
    assert.ok(SYSTEM_PROMPT.includes(`[à compléter : ${libelle}]`), libelle);
  }
  assert.match(SYSTEM_PROMPT, /un seul renseignement par crochet ; jamais « \[Téléphone\] », « \[Nom du signataire\] » ni « \[Nom, fonction, téléphone – à compléter\] »/);
  // Les coordonnées « telles quelles » : seulement dans la lettre postale ; l'e-mail n'en porte aucune (aucune contradiction).
  assert.match(SYSTEM_PROMPT, /- Dans cover_letter seulement \(la lettre postale\), où les coordonnées de l'entreprise sont attendues .* écris-la telle quelle/);
  assert.equal(SYSTEM_PROMPT.match(/telle quelle/g)?.length, 1, "une seule fois, pour la lettre postale");
  // Le reste ne change pas : pas de prix, pas d'invention.
  assert.match(SYSTEM_PROMPT, /Ne mentionne aucun prix, rabais ni montant d'offre/);
});

test("aide-mémoire pour l'appel : écrit dans la même rédaction, jamais envoyé ; une lettre d'avant n'en a pas", async () => {
  const { aideMemoireDe } = await import("./draft");
  const { textesQuiPartent } = await import("./crochets");
  assert.match(SYSTEM_PROMPT, /aide_memoire : aide-mémoire pour appeler .* jamais envoyé : points : trois points courts/);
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
