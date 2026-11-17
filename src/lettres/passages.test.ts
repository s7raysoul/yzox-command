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
  // Un seul renseignement que la carte connaît : prérempli aussi (N5).
  assert.deepEqual(preremplirPassage("localité", { localite: "Fribourg" }), { valeur: "Fribourg", reste: [] });
  assert.deepEqual(preremplirPassage("e-mail", { email: "a@b.ch" }), { valeur: "a@b.ch", reste: [] });
  assert.equal(preremplirPassage("e-mail", {}), null);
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

test("étape 9 : retirer la signature en double, montrer ce qui part", async () => {
  const { retirerSignatureDouble } = await import("./passages");
  const bloc = "Jean Exemple\nGérant\nExemple Sàrl\n021 000 00 00";
  assert.deepEqual(retirerSignatureDouble("Nos salutations distinguées. Jean Exemple, Gérant, 021 000 00 00", bloc), {
    texte: "Nos salutations distinguées.",
    retire: "Jean Exemple, Gérant, 021 000 00 00",
  });
  assert.deepEqual(retirerSignatureDouble("Avec nos salutations distinguées,\n\nJean Exemple\nGérant\n", bloc), { texte: "Avec nos salutations distinguées,", retire: "Jean Exemple\nGérant" });
  assert.equal(retirerSignatureDouble("Jean Exemple vous propose une visite. Avec nos salutations distinguées,", bloc), null);
});

test("étape 9 : les notes « À vérifier » encore vraies", async () => {
  const { notesEncoreVraies } = await import("./passages");
  const su = {
    textes: ["Madame, Monsieur, … [à compléter : années d'activité]"],
    carte: { telephone: "021 000 00 00", email: "a@b.ch", signataire: "Jean Exemple" },
    destinataire: { email: "bureau@exemple.ch" },
  };
  const notes = [
    "[à compléter : téléphone] – numéro de téléphone absent du profil",
    "Ajouter la signature de l'entreprise",
    "Adresse e-mail du destinataire : pas dans le dossier",
    "[à compléter : années d'activité] : à indiquer",
    "Vérifier la surface du chantier",
  ];
  assert.deepEqual(notesEncoreVraies(notes, su), ["[à compléter : années d'activité] : à indiquer", "Vérifier la surface du chantier"]);
});

test("étape 9 : les coordonnées de l'entreprise reprises dans le texte de l'e-mail", async () => {
  const { coordonneesDansLeTexte } = await import("./passages");
  assert.equal(coordonneesDansLeTexte("Appelez-nous au 021 000 00 00.", { telephone: "021 000 00 00" }), true);
  assert.equal(coordonneesDansLeTexte("Écrivez à A@B.ch", { email: "a@b.ch" }), true);
  assert.equal(coordonneesDansLeTexte("Nous restons à votre disposition.", { telephone: "021 000 00 00", email: "a@b.ch" }), false);
});

test("étape 9 : la marque [Essai] n'est pas un passage cité ; un passage complété ferme la note", async () => {
  const { notesEncoreVraies } = await import("./passages");
  const su = { textes: ["[Essai] Objet", "Madame, Monsieur, depuis 1998."], carte: {}, destinataire: {} };
  assert.deepEqual(notesEncoreVraies(["[Essai] Indiquer [à compléter : années d'activité]."], su), []);
  assert.deepEqual(notesEncoreVraies(["[Essai] Le chantier démarre au printemps."], su), ["[Essai] Le chantier démarre au printemps."]);
});

test("étape 14 (13, N2) : la raison sociale de la carte ferme sa note ; une lettre partie ne garde pas les notes « avant l'envoi »", async () => {
  const { notesEncoreVraies } = await import("./passages");
  const notes = ["Raison sociale de l'entreprise à indiquer.", "Vérifier le nom de l'architecte avant l'envoi.", "Le chantier démarre au printemps."];
  const base = { textes: ["Madame, Monsieur,"], carte: { raisonSociale: "Essai Sàrl" }, destinataire: {} };
  assert.deepEqual(notesEncoreVraies(notes, base), ["Vérifier le nom de l'architecte avant l'envoi.", "Le chantier démarre au printemps."]);
  assert.deepEqual(notesEncoreVraies(notes, { ...base, partie: true }), ["Le chantier démarre au printemps."]);
});

// Relecteur (lettre-sans-ancien-editeur) : une note sur l'adjudicateur se cachait dès que l'entreprise avait un e-mail.
test("une note sur l'adjudicateur (ou le mandant) concerne le destinataire, jamais une coordonnée de l'entreprise", async () => {
  const { notesEncoreVraies, parleDuDestinataire } = await import("./passages");
  const { vientDeLaCarte } = await import("./a-verifier");
  const su = {
    textes: ["[Essai] Lettre"],
    carte: { telephone: "026 000 00 00", email: "info@exemple.invalid", signataire: "[Essai] Nom", fonction: "Gérant", localite: "Bulle", adresse: "[Essai] Rue 1", raisonSociale: "[Essai] SA" },
    destinataire: { email: null },
  };
  for (const note of ["Indiquer l'adresse e-mail de l'adjudicateur", "Le pouvoir adjudicateur n'a pas de téléphone connu", "L'e-mail du mandant manque", "Le numéro de téléphone du maître de l'ouvrage manque"]) {
    assert.equal(parleDuDestinataire(note), true, note);
    // Encore vraie tant que le destinataire n'a pas d'adresse, même si l'entreprise a un e-mail et un téléphone.
    assert.deepEqual(notesEncoreVraies([note], su), [note], note);
    assert.equal(vientDeLaCarte(note), false, note);
  }
  // L'adresse de l'adjudicateur connue : la note e-mail se ferme.
  assert.deepEqual(notesEncoreVraies(["Indiquer l'adresse e-mail de l'adjudicateur"], { ...su, destinataire: { email: "marches@commune.invalid" } }), []);
  // Une coordonnée de l'entreprise reste à elle.
  assert.equal(parleDuDestinataire("Le téléphone de l'entreprise manque"), false);
  assert.deepEqual(notesEncoreVraies(["Le téléphone de l'entreprise manque"], su), []);
});
