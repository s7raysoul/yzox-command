import assert from "node:assert/strict";
import { test } from "node:test";
import { texteOui } from "./bordereau-ecran";

test("étape 14 (1) : le oui reprend la ligne « Fourniture | Pose » à regarder", () => {
  assert.equal(texteOui([]), "Oui, c'est la bonne colonne");
  assert.equal(texteOui([6]), "J'ai regardé la ligne 6 : oui, c'est la bonne colonne");
  assert.equal(texteOui([12, 6, 6]), "J'ai regardé les lignes 6 et 12 : oui, c'est la bonne colonne");
});

test("étape 14 (2) : une série dit quand elle est arrivée, si elle est la plus récente, et ce que l'application peut en faire", async () => {
  const { texteSerie } = await import("./bordereau-ecran");
  const a = { id: "a", deposeeLe: "2026-11-15T10:00:00Z", lisible: true, remplissable: true, raison: null, choisie: false, chiffree: true };
  const b = { id: "b", deposeeLe: "2026-11-16T10:00:00Z", lisible: true, remplissable: false, raison: "Deux prix par poste.", choisie: false, chiffree: false };
  const jour = (iso: string) => (iso.startsWith("2026-11-16") ? "16 nov." : "15 nov.");
  assert.deepEqual(texteSerie(a, [a, b], jour), { quand: "Reçue le 15 nov. · celle du chiffrage affiché", quoi: "Ses prix peuvent être remplis par l'application." });
  assert.deepEqual(texteSerie(b, [a, b], jour), { quand: "Reçue le 16 nov. · la plus récente", quoi: "L'application la lit, mais ne peut pas y écrire les prix : deux prix par poste." });
});

test("étape 14 (4) : une lettre postée sans réponse propose de l'appeler quand le numéro est connu ; jamais un geste mort", async () => {
  const { suitesDeRelance } = await import("./bordereau-ecran");
  assert.deepEqual(suitesDeRelance({ parEmail: false, reponse: null, telephone: "021 000 00 00", deuxiemeLettrePossible: false }), ["appeler"]);
  assert.deepEqual(suitesDeRelance({ parEmail: false, reponse: "pas_joint", telephone: "021 000 00 00", deuxiemeLettrePossible: true }), ["appeler", "deuxiemeLettre"]);
  assert.deepEqual(suitesDeRelance({ parEmail: false, reponse: null, telephone: null, deuxiemeLettrePossible: false }), []);
  assert.deepEqual(suitesDeRelance({ parEmail: false, reponse: "visite", telephone: "021", deuxiemeLettrePossible: true }), []);
  assert.deepEqual(suitesDeRelance({ parEmail: true, reponse: null, telephone: "021", deuxiemeLettrePossible: true }), []);
});

test("étape 14 (5, 6) : la barre des prix tapés, et la ligne qui mène aux postes à chiffrer", async () => {
  const { texteAEnregistrer, texteAChiffrer } = await import("./bordereau-ecran");
  assert.equal(texteAEnregistrer(2), "2 prix à enregistrer · Enregistrer");
  assert.equal(texteAChiffrer(30), "30 postes à chiffrer");
  assert.equal(texteAChiffrer(1), "1 poste à chiffrer");
  assert.equal(texteAChiffrer(0), null);
});

test("étape 14 (7) : un seul bouton principal ; « J'ai déposé l'offre » secondaire tant que le bordereau n'est pas téléchargé", async () => {
  const { boutonDepot } = await import("./bordereau-ecran");
  assert.deepEqual(boutonDepot({ depose: false, bordereauARemplir: true, telecharge: false }), { texte: "J'ai déposé l'offre", principal: false });
  assert.deepEqual(boutonDepot({ depose: false, bordereauARemplir: true, telecharge: true }), { texte: "J'ai déposé l'offre", principal: true });
  assert.deepEqual(boutonDepot({ depose: false, bordereauARemplir: false, telecharge: false }), { texte: "J'ai déposé l'offre", principal: true });
  assert.deepEqual(boutonDepot({ depose: true, bordereauARemplir: true, telecharge: true }), { texte: "Corriger le dépôt", principal: false });
});

test("étape 14 (8) : « 31 postes · 2 recevront, 29 resteront vides » et la ligne masquée à part ; le compte rendu pareil", async () => {
  const { compteFeuille, separerVides } = await import("./bordereau-ecran");
  // Le classeur du tour 11 : feuille 1, 31 postes, 2 prix tapés, une ligne masquée (non lue) comptée dans les vides.
  assert.deepEqual(compteFeuille({ postes: 31, recevront: 2, resterontVides: 30, dejaRemplies: 0 }), { videsPostes: 29, autresLignes: 1 });
  assert.deepEqual(compteFeuille({ postes: 3, recevront: 0, resterontVides: 3, dejaRemplies: 0 }), { videsPostes: 3, autresLignes: 0 });
  const v = [{ raison: "Sans prix : à chiffrer par vous." }, { raison: "Ligne masquée par l'adjudicateur : jamais remplie." }];
  const s = separerVides(v);
  assert.equal(s.postes.length, 1);
  assert.equal(s.horsPostes.length, 1);
});

test("étape 14 (9) : pas « saisis par vous » sans prix, et jamais « .. »", async () => {
  const { origineDesPrix, avecPoint } = await import("./bordereau-ecran");
  assert.equal(origineDesPrix({ avecPrix: 0, bibliotheque: 0 }), "Aucun prix pour l'instant");
  assert.equal(origineDesPrix({ avecPrix: 2, bibliotheque: 0 }), "Prix saisis par vous");
  assert.equal(origineDesPrix({ avecPrix: 5, bibliotheque: 3 }), "Prix de votre bibliothèque et saisis par vous");
  assert.equal(avecPoint("Bibliothèque de prix vide (fiche de l'entreprise)."), "Bibliothèque de prix vide (fiche de l'entreprise).");
  assert.equal(avecPoint("Le chiffrage a échoué"), "Le chiffrage a échoué.");
  assert.equal(avecPoint("Chiffrage en cours…"), "Chiffrage en cours…");
});

test("étape 14 (10) : après le téléchargement, la trace et l'étape suivante", async () => {
  const { apresTelechargement } = await import("./bordereau-ecran");
  assert.equal(apresTelechargement(null, () => "16 nov."), null);
  assert.deepEqual(apresTelechargement("2026-11-16T10:00:00Z", () => "16 nov."), {
    trace: "Bordereau téléchargé le 16 nov.",
    suite: "Déposez-le chez l'adjudicateur, puis revenez noter : « J'ai déposé l'offre ».",
  });
});
