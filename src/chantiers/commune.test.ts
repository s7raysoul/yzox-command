import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseCommune, retourCommune, aLaCommune, cleCommune, communeDemandee, communesCherchees, motTermine, phraseCommune, regleToutes, titreCommune } from "./commune";

// La liste d'une commune : toujours avec son canton (Cressier NE n'est pas Cressier FR).

test("l'adresse d'une commune porte la commune et le canton ; « Carouge (GE) » s'écrit « Carouge »", () => {
  assert.equal(adresseCommune("Cressier", "NE"), "/chantiers?commune=Cressier&canton=NE");
  assert.equal(adresseCommune("Carouge (GE)", "GE"), "/chantiers?commune=Carouge&canton=GE");
  assert.equal(adresseCommune("Cressier", "FR", "e1"), "/chantiers?commune=Cressier&canton=FR&entreprise=e1");
});

test("la commune et le canton se lisent ensemble, ou pas du tout", () => {
  assert.deepEqual(communeDemandee("Cressier", "ne"), { commune: "Cressier", canton: "NE" });
  assert.equal(communeDemandee("Cressier", undefined), null);
  assert.equal(communeDemandee(undefined, "NE"), null);
  assert.equal(communeDemandee("Cressier", "ZH"), null);
  assert.equal(communeDemandee("  ", "NE"), null);
});

test("titre et phrase de la liste", () => {
  assert.equal(titreCommune("Cressier", "NE"), "Chantiers à Cressier (NE)");
  assert.equal(titreCommune("Le Landeron", "NE"), "Chantiers au Landeron (NE)");
  assert.equal(aLaCommune("Les Bayards"), "aux Bayards");
  assert.equal(aLaCommune("La Chaux-de-Fonds"), "à La Chaux-de-Fonds");
  assert.equal(aLaCommune("L'Abbaye"), "à L'Abbaye");
  assert.equal(aLaCommune("Lens"), "à Lens");
  assert.equal(phraseCommune(0, 0), "Aucun chantier publié dans la commune.");
  assert.equal(phraseCommune(3, 0), "3 chantiers.");
  assert.equal(phraseCommune(54, 29), "54 chantiers, dont 29 terminés sans décision.");
  assert.equal(phraseCommune(2, 1), "2 chantiers, dont 1 terminé sans décision.");
  assert.equal(phraseCommune(4, 4), "4 chantiers, tous terminés sans décision.");
  assert.equal(motTermine("enquete"), "Enquête terminée");
  assert.equal(motTermine("appel_offres"), "Appel d'offres terminé");
});

test("Chercher propose la liste de la commune tapée, une par canton", () => {
  assert.equal(cleCommune("Marin-Epagnier"), cleCommune("Marin - Epagnier"));
  assert.equal(cleCommune("Carouge (GE)"), "carouge");
  const trouves = [
    { commune: "Cressier", canton: "NE" },
    { commune: "Cressier", canton: "FR" },
    { commune: "Cressier", canton: "NE" },
    { commune: "Le Landeron", canton: "NE" },
    { commune: null, canton: "VD" },
  ];
  assert.deepEqual(communesCherchees("cressier", trouves), [
    { commune: "Cressier", canton: "NE" },
    { commune: "Cressier", canton: "FR" },
  ]);
  assert.deepEqual(communesCherchees("villa", trouves), []);
});

test("l'article du début ne compte pas : « landeron » propose Le Landeron, « le landeron » aussi", () => {
  const trouves = [
    { commune: "Le Landeron", canton: "NE" },
    { commune: "La Chaux-de-Fonds", canton: "NE" },
  ];
  assert.deepEqual(communesCherchees("landeron", trouves), [{ commune: "Le Landeron", canton: "NE" }]);
  assert.deepEqual(communesCherchees("Le Landeron", trouves), [{ commune: "Le Landeron", canton: "NE" }]);
  assert.deepEqual(communesCherchees("chaux de fonds", trouves), [{ commune: "La Chaux-de-Fonds", canton: "NE" }]);
  assert.deepEqual(communesCherchees("le", trouves), []);
});

test("la règle de « Toutes » se dit sous ses nombres, jamais avec une entreprise choisie", () => {
  assert.match(regleToutes(null) ?? "", /étape la plus avancée : ce n'est pas la somme/);
  assert.equal(regleToutes("e1"), null);
});

test("un chantier ouvert depuis une commune y ramène, même sans historique ; ailleurs, le retour habituel", () => {
  assert.deepEqual(retourCommune("chantiers:commune", { commune: "Cressier", canton: "NE" }), {
    href: "/chantiers?commune=Cressier&canton=NE",
    label: "la commune",
    arriere: true,
  });
  assert.equal(retourCommune("chantiers:commune", { commune: "Carouge (GE)", canton: "GE" }, "e1")?.href, "/chantiers?commune=Carouge&canton=GE&entreprise=e1");
  assert.equal(retourCommune("chantiers:nouveau", { commune: "Cressier", canton: "NE" }), null);
  assert.equal(retourCommune("chantiers:commune", { commune: null, canton: "NE" }), null);
  assert.equal(retourCommune("chantiers:commune", { commune: "Zurich", canton: "ZH" }), null);
  assert.equal(retourCommune(null, null), null);
});
