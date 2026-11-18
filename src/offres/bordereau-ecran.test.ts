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
  assert.deepEqual(texteSerie(a, [a, b], jour), { quand: "Reçue le 15 nov. · vos prix actuels", quoi: "Ses prix peuvent être remplis par l'application." });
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
  assert.deepEqual(boutonDepot({ depose: false, bordereauARemplir: true, telecharge: false, resteAFaire: true }), { texte: "J'ai déposé l'offre", principal: false });
  assert.deepEqual(boutonDepot({ depose: false, bordereauARemplir: true, telecharge: true, resteAFaire: true }), { texte: "J'ai déposé l'offre", principal: true });
  // Offre neuve (vu au navigateur) : rien à remplir encore, mais des choses à faire : secondaire, comme dans la maquette.
  assert.deepEqual(boutonDepot({ depose: false, bordereauARemplir: false, telecharge: false, resteAFaire: true }), { texte: "J'ai déposé l'offre", principal: false });
  assert.deepEqual(boutonDepot({ depose: false, bordereauARemplir: false, telecharge: false, resteAFaire: false }), { texte: "J'ai déposé l'offre", principal: true });
  assert.deepEqual(boutonDepot({ depose: true, bordereauARemplir: true, telecharge: true, resteAFaire: false }), { texte: "Corriger le dépôt", principal: false });
});

test("étape 14 (8) : les lignes non lues dites à part, jamais avec les postes laissés vides", async () => {
  const { texteAutresLignes, separerVides } = await import("./bordereau-ecran");
  assert.equal(texteAutresLignes(0), null);
  assert.equal(texteAutresLignes(1), "1 ligne n'est pas lue comme un poste");
  assert.equal(texteAutresLignes(2), "2 lignes ne sont pas lues comme des postes");
  const s = separerVides([{ raison: "Sans prix" }, { raison: "Ligne masquée", nonLue: true as const }]);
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
    perime: false,
  });
});

// Dernier tour du lot 4 (point 5) : un prix changé après le téléchargement, le fichier n'a plus les bons prix.
test("lot 4 : prix changés depuis le téléchargement : le retélécharger, et « J'ai déposé l'offre » redevient secondaire", async () => {
  const { apresTelechargement, boutonDepot, PRIX_CHANGES_DEPUIS } = await import("./bordereau-ecran");
  const a = apresTelechargement("2026-11-16T10:00:00.000+00:00", () => "16 nov.", "2026-11-16T10:05:00.000+00:00");
  assert.deepEqual(a, { trace: "Bordereau téléchargé le 16 nov.", suite: PRIX_CHANGES_DEPUIS, perime: true });
  assert.equal(PRIX_CHANGES_DEPUIS, "Vos prix ont changé depuis ce téléchargement : téléchargez-le de nouveau.");
  // Le chiffrage écrit avant le téléchargement (ou à la même heure) : le fichier est à jour.
  assert.equal(apresTelechargement("2026-11-16T10:00:00Z", () => null, "2026-11-16T09:59:00Z")?.perime, false);
  assert.equal(apresTelechargement("2026-11-16T10:00:00Z", () => null, "2026-11-16T10:00:00Z")?.perime, false);
  // L'offre ne compte un téléchargement que s'il est à jour.
  assert.deepEqual(boutonDepot({ depose: false, bordereauARemplir: true, telecharge: !a!.perime, resteAFaire: false }), { texte: "J'ai déposé l'offre", principal: false });
});

test("étape 14 (9) : jamais « Relancer le chiffrage » quand la relance échouerait encore", async () => {
  const { proposerRelance } = await import("./bordereau-ecran");
  assert.equal(proposerRelance(true, null), true);
  assert.equal(proposerRelance(true, { relancable: true }), true);
  assert.equal(proposerRelance(true, { relancable: false }), false);
  assert.equal(proposerRelance(false, { relancable: true }), false);
});

test("étape 14 : une entreprise sans liste de prix peut ajouter sa série ; la phrase le dit", async () => {
  const { texteDepotSerie } = await import("./bordereau-ecran");
  // Sans liste de prix : la phrase courte ; la raison (« Aucune liste de prix… ») est dite une fois, sous le dépôt.
  assert.match(texteDepotSerie(0), /ses postes s'affichent ici, vous tapez vos prix/);
  assert.doesNotMatch(texteDepotSerie(0), /Aucune liste de prix/);
  assert.match(texteDepotSerie(120), /bibliothèque de prix \(120 prix\)/);
});

test("étape 14 : « sans prix » (aucun prix connu) et « laissée vide » (un prix existe, l'unité diffère), un mot chacun", async () => {
  const { motCaseVide } = await import("./bordereau-ecran");
  assert.equal(motCaseVide("Sans prix : à chiffrer par vous."), "sans prix");
  assert.equal(motCaseVide("Unité différente : m2 dans le bordereau, m dans votre bibliothèque."), "laissée vide");
});

test("étape 14 (G4) : quitter la page avec des prix tapés demande confirmation, au singulier comme au pluriel", async () => {
  const { texteQuitter } = await import("./bordereau-ecran");
  assert.equal(texteQuitter(1), "1 prix tapé n'est pas enregistré. Quitter la page sans l'enregistrer ?");
  assert.equal(texteQuitter(2), "2 prix tapés ne sont pas enregistrés. Quitter la page sans les enregistrer ?");
});

test("étape 14 : une case vide dit son mot une fois, puis ce qu'il reste à faire (jamais « sans prix » deux fois)", async () => {
  const { detailCaseVide } = await import("./bordereau-ecran");
  assert.equal(detailCaseVide("Sans prix : à chiffrer par vous."), "À chiffrer par vous.");
  assert.equal(detailCaseVide("Unité différente : m2 dans le bordereau."), "Unité différente : m2 dans le bordereau.");
});

// Dernier tour du lot 4 (point 4) : chaque prix se garde en quittant sa case.
test("lot 4 : un prix se garde seulement s'il a changé depuis le dernier envoi réussi", async () => {
  const { doitGarderLePrix } = await import("./bordereau-ecran");
  assert.equal(doitGarderLePrix("", undefined), false);
  assert.equal(doitGarderLePrix(" 12.50 ", undefined), true);
  assert.equal(doitGarderLePrix("12.50", "12.50"), false);
  assert.equal(doitGarderLePrix("13", "12.50"), true);
  // Vider une case déjà gardée : c'est un changement (le poste repasse sans prix).
  assert.equal(doitGarderLePrix("", "12.50"), true);
});

test("lot 4 : ce qui se dit sous la case", async () => {
  const { texteDuPrix, PRIX_CHANGES_APRES_OUI } = await import("./bordereau-ecran");
  assert.equal(texteDuPrix({ sorte: "envoi" }), "Enregistrement…");
  assert.equal(texteDuPrix({ sorte: "garde", totalLigne: "CHF 1 250" }), "Enregistré · CHF 1 250 pour la ligne");
  assert.equal(texteDuPrix({ sorte: "garde", totalLigne: null }), "Enregistré");
  assert.equal(texteDuPrix({ sorte: "echec", raison: "Pas de réseau : réessayez." }), "Pas enregistré. Pas de réseau : réessayez.");
  assert.equal(PRIX_CHANGES_APRES_OUI, "Vos prix ont changé après votre oui : relisez le compte rendu.");
});

// Relecture finale du lot 4 (point 1) : le tableau de l'offre sur ordinateur part des prix déjà là.
test("lot 4 : la case part du prix déjà gardé, et ne le renvoie que s'il change", async () => {
  const { prixEnTexte, doitGarderLePrix } = await import("./bordereau-ecran");
  assert.equal(prixEnTexte(null), "");
  assert.equal(prixEnTexte(41), "41.00");
  assert.equal(prixEnTexte(2.8), "2.80");
  assert.equal(prixEnTexte(1.255), "1.255");
  // 41 déjà là : rien ne part tant que la case n'est pas changée ; 42 tapé part.
  assert.equal(doitGarderLePrix(prixEnTexte(41), prixEnTexte(41)), false);
  assert.equal(doitGarderLePrix("42", prixEnTexte(41)), true);
});

// Relecture finale du lot 4 (point 6) : un prix refusé dit ce que le total compte encore.
test("lot 4 : un prix refusé dit que le total garde l'ancien prix", async () => {
  const { texteDuPrix } = await import("./bordereau-ecran");
  assert.equal(
    texteDuPrix({ sorte: "echec", raison: "Prix illisible : tapez un nombre.", ancien: 41 }),
    "Pas enregistré. Prix illisible : tapez un nombre. Le total garde l'ancien prix : 41.",
  );
  assert.equal(texteDuPrix({ sorte: "echec", raison: "Pas de réseau : réessayez.", ancien: 12.5 }), "Pas enregistré. Pas de réseau : réessayez. Le total garde l'ancien prix : 12.50.");
  assert.equal(texteDuPrix({ sorte: "echec", raison: "Pas de réseau : réessayez.", ancien: null }), "Pas enregistré. Pas de réseau : réessayez. Le total ne compte pas ce poste.");
});

// Relecture finale du lot 4 (point 8) : « Garder celle-ci » dit que les prix restent.
test("lot 4 : « Garder celle-ci » : « Série gardée : vos prix restent. »", async () => {
  const { messageDuChoixDeSerie } = await import("./bordereau-ecran");
  assert.deepEqual(messageDuChoixDeSerie(true, { message: "Série choisie : son chiffrage est déjà fait." }), { texte: "Série gardée : vos prix restent.", erreur: false });
  assert.deepEqual(messageDuChoixDeSerie(true, { message: "Série gardée : vos prix restent." }), { texte: "Série gardée : vos prix restent.", erreur: false });
  assert.deepEqual(messageDuChoixDeSerie(false, { message: "Série choisie : le chiffrage est lancé." }), { texte: "Série choisie : le chiffrage est lancé.", erreur: false });
  assert.deepEqual(messageDuChoixDeSerie(true, { error: "Offre déposée : le chiffrage ne se modifie plus." }), { texte: "Offre déposée : le chiffrage ne se modifie plus.", erreur: true });
});

// Début des travaux, vu au navigateur : une offre partie et gagnée gardait « J'ai déposé l'offre » en bouton principal.
test("début des travaux : une offre partie dont le résultat est noté ne propose plus « J'ai déposé l'offre »", async () => {
  const { depotPropose } = await import("./bordereau-ecran");
  const o = { draft: true, statut: "envoye", depose: false, outcome: null };
  assert.equal(depotPropose(o), true);
  assert.equal(depotPropose({ ...o, outcome: "en_attente" }), true);
  assert.equal(depotPropose({ ...o, outcome: "gagne" }), false);
  assert.equal(depotPropose({ ...o, outcome: "perdu" }), false);
  // Déposée : « Corriger le dépôt » reste, avec ou sans résultat.
  assert.equal(depotPropose({ ...o, statut: "pret", depose: true, outcome: "gagne" }), true);
  // Écartée, ou sans offre : rien.
  assert.equal(depotPropose({ ...o, statut: "ignore" }), false);
  assert.equal(depotPropose({ ...o, draft: false }), false);
});

// Contrôle d'ensemble (G8) : le bouton fixe de l'offre propose le prochain geste utile ; le délai passé se dit.
test("offre : le prochain geste (pièces, puis textes, puis le dépôt), « J'ai déposé l'offre » toujours atteignable", async () => {
  const { prochainGesteOffre } = await import("./bordereau-ecran");
  const base = { depose: false, bordereauARemplir: false, telecharge: false, piecesManquantes: 4, passages: 7, delaiPasse: false };
  assert.deepEqual(prochainGesteOffre(base), { geste: "pieces", texte: "Compléter les pièces", principal: true, depotDiscret: true });
  assert.deepEqual(prochainGesteOffre({ ...base, piecesManquantes: 0 }), { geste: "textes", texte: "Compléter les textes", principal: true, depotDiscret: true });
  assert.deepEqual(prochainGesteOffre({ ...base, piecesManquantes: 0, passages: 0 }), { geste: "deposer", texte: "J'ai déposé l'offre", principal: true, depotDiscret: false });
  // Délai passé : compléter ne sert plus ; il reste à dire si elle a été remise.
  assert.deepEqual(prochainGesteOffre({ ...base, delaiPasse: true }), { geste: "deposer", texte: "J'ai déposé l'offre", principal: true, depotDiscret: false });
  // Le bordereau à remplir garde sa règle ; une offre déposée se corrige.
  assert.equal(prochainGesteOffre({ ...base, bordereauARemplir: true }).principal, false);
  assert.deepEqual(prochainGesteOffre({ ...base, depose: true }), { geste: "deposer", texte: "Corriger le dépôt", principal: false, depotDiscret: false });
});

test("offre : le délai de remise passé, dit avec l'échelle du temps", async () => {
  const { texteDelaiPasse } = await import("./bordereau-ecran");
  assert.equal(texteDelaiPasse(0), "Le délai de remise est passé aujourd'hui.");
  assert.equal(texteDelaiPasse(1), "Le délai de remise est passé depuis hier.");
  assert.equal(texteDelaiPasse(5), "Le délai de remise est passé depuis 5 jours.");
  assert.equal(texteDelaiPasse(19), "Le délai de remise est passé depuis 2 semaines.");
  assert.equal(texteDelaiPasse(75), "Le délai de remise est passé depuis 2 mois.");
});
