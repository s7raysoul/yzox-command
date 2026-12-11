import assert from "node:assert/strict";
import { test } from "node:test";
import { communeSure, contientUnNom, ENTREPRISE_NON_LUE, entrepriseSure, MOTS_COURANTS, motsDesDesignations, naturesLues, numeroDuDevis, sansPersonne } from "./personnes";

// Les entrées relevées par la relecture du 11.12.2026 (noms inventés).

test("le filet : civilités avec et sans point, libellés, téléphones, e-mails, sites, références, rues abrégées", () => {
  const cas: [string, string][] = [
    ["Chez M Dupont", "Chez [personne]"],
    ["Mr Smith", "[personne]"],
    ["Mme. Rossi", "[personne]"],
    ["Sig. Bianchi", "[personne]"],
    ["M. de Pury", "[personne]"],
    ["Contact : Pierre Martin", "Contact : [personne]"],
    ["vendeur : Z - Paul Exemple", "vendeur : [personne]"],
    ["tél. 079/123.45.67", "tél. [téléphone]"],
    ["+41 (0)21 123 45 67", "[téléphone]"],
    ["jean.dupont @ x.ch", "[adresse]"],
    ["jean (at) exemple . ch", "[adresse]"],
    ["voir www.exemple.ch/offre", "voir [site]"],
    ["Réf. DUPONT-12345", "[référence]"],
    ["Projet : 12345-Testeur-Village", "[référence]"],
    ["DUPONT-12345", "[référence]"],
    ["Ch. des Vignes 14bis", "[adresse]"],
    ["Av. de la Gare 3", "[adresse]"],
    ["Rte du Lac 2a, 1000 Ville", "[adresse], 1000 Ville"],
  ];
  for (const [entree, sortie] of cas) assert.equal(sansPersonne(entree), sortie, entree);
});

test("le filet ne touche pas aux mots du métier", () => {
  for (const t of [
    "Fourniture d'un chemin de câbles 60 mm",
    "2 places de parc",
    "Panneau Fermacell 12.5 mm, joints collés",
    "selon projet d'architecte",
    "Fenêtre 2 vantaux 1250 x 1400 mm, Uw 0.93",
    "Dim. 900/2100, 6 pièces, prix achat 300.- TTC",
    "Isolation λ = 0.034 W/m2K, ρ = 20 kg/m3",
    "Fourniture du client",
  ]) {
    assert.equal(sansPersonne(t), t, t);
  }
});

test("les noms connus (le patron, l'équipe), partout, sans majuscules ni accents, en mot entier", () => {
  assert.equal(sansPersonne("Villa Testeur, chez TESTEUR", ["Paul Testeur"]), "Villa [personne], chez [personne]");
  assert.equal(sansPersonne("Testeurs de joints", ["Paul Testeur"]), "Testeurs de joints");
  assert.ok(contientUnNom("D-118-Testeur", ["Paul Testeur"]));
});

test("formes fermées : numéro, commune, nature des travaux", () => {
  assert.equal(numeroDuDevis("D-118 Villa Testeur"), "D-118");
  assert.equal(numeroDuDevis("DUPONT-12345"), null);
  assert.equal(numeroDuDevis("D260001 / 12345-Exemple"), "D260001");
  assert.equal(numeroDuDevis("Offre N° 2026 0042"), "20260042");
  assert.equal(numeroDuDevis("sans numéro"), null);
  assert.equal(numeroDuDevis("TE-118", ["Paul Te"]), "TE-118", "un mot de deux lettres n'est pas cherché");
  const localites = new Set(["village essai", "le mont sur lausanne"]);
  assert.equal(communeSure("1000 Village-Essai", localites), "Village-Essai");
  assert.equal(communeSure("Le Mont-sur-Lausanne", localites), "Le Mont-sur-Lausanne");
  assert.equal(communeSure("chemin des Essais 14", localites), null);
  assert.equal(communeSure("Rossi", localites), null, "un mot à majuscule qui n'est pas une localité");
  assert.equal(communeSure("Village-Essai", null), null, "sans la liste officielle : rien");
  assert.deepEqual(naturesLues(["stores", "texte libre", "stores", 3]), ["stores"]);
});

test("deuxième relecture : les noms connus ne détruisent pas les mots du métier ; prénom et nom ensemble, oui", () => {
  const equipe = ["Pierre Roche", "Luc Bois"];
  for (const t of ["Pierre naturelle, dallage", "Isolation en laine de roche 140 mm", "Bardage bois douglas", "Poutre en bois massif"]) {
    assert.equal(sansPersonne(t, equipe), t, t);
  }
  assert.equal(sansPersonne("Visite avec Pierre Roche", equipe), "Visite avec [personne]");
  assert.equal(sansPersonne("Visite avec Roche Pierre", equipe), "Visite avec [personne]");
  assert.equal(sansPersonne("Villa Testeur", ["Paul Testeur"]), "Villa [personne]", "un nom qui n'est pas un mot courant est retiré seul");
  const motsDeLaBibliotheque = motsDesDesignations(["Fermacell Testeur 12.5 mm"]);
  assert.equal(sansPersonne("Plaque Testeur", ["Paul Testeur"], new Set([...MOTS_COURANTS, ...motsDeLaBibliotheque])), "Plaque Testeur", "un mot de la bibliothèque n'est pas retiré seul");
});

test("deuxième relecture : le filet ne casse plus « client », « responsable », « DN 100-ABC », « 123-Alu »", () => {
  for (const t of [
    "Fourniture du client Sika, pose par nous",
    "Responsable du chantier sur place",
    "Tuyau DN 100-ABC",
    "Profil 123-Alu anodisé",
    "Chemin de câbles galvanisé",
  ]) {
    assert.equal(sansPersonne(t), t, t);
  }
});

test("deuxième relecture : ce qui passait encore est retiré", () => {
  const cas: [string, string][] = [
    ["mobile +33 6 12 34 56 78", "mobile [téléphone]"],
    ["Tel. +49 170 1234567", "Tel. [téléphone]"],
    ["IBAN CH93 0076 2011 6238 5295 7", "IBAN [compte]"],
    ["AVS 756.1234.5678.97", "AVS [compte]"],
    ["Herrn Meier", "[personne]"],
    ["chez les Rossi", "chez les [personne]"],
    ["Contact : pierre martin, 3e étage", "Contact : [personne], 3e étage"],
    ["Chemin des Vignes", "[adresse]"],
    ["Ch. des Vignes, 1000 Ville", "[adresse], 1000 Ville"],
  ];
  for (const [entree, sortie] of cas) assert.equal(sansPersonne(entree), sortie, entree);
  assert.equal(numeroDuDevis("079 123 45 67"), null);
  assert.equal(numeroDuDevis("0791234567"), null);
  assert.equal(numeroDuDevis("756.1234.5678.97"), null);
  assert.equal(numeroDuDevis("CH93 0076 2011 6238 5295 7"), null);
  assert.equal(numeroDuDevis("+33 6 12 34 56 78"), null);
  assert.deepEqual(entrepriseSure("Monsieur Exemple, charpente", []), { entreprise: ENTREPRISE_NON_LUE, note: "entreprise non gardée : elle nommait une personne" });
  assert.deepEqual(entrepriseSure("Paul Testeur Charpente Sàrl", ["Paul Testeur"]), { entreprise: ENTREPRISE_NON_LUE, note: "entreprise non gardée : elle nommait une personne" });
  assert.deepEqual(entrepriseSure("Exemple Bois SA, www.exemple.ch", []), { entreprise: "Exemple Bois SA", note: null });
});
