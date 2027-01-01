import assert from "node:assert/strict";
import { test } from "node:test";
import { lienChantier } from "@/chantiers/chantiers";
import { entrepriseAffichee } from "@/companies/choix";
import { autreEntrepriseDuLien, lienLettreOffre, lireNavigationFiche, retourDeFiche, retourLettreOffre } from "./navigation-fiche";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const actives = [{ id: A }, { id: B }];
const lieu = { commune: "Genève", canton: "GE" };
const pagination = { n: "50", a: "10", p: "501", pour: "garde", apres: "cle-suite", dn: "4" };

function lireLien(href: string) {
  return lireNavigationFiche(Object.fromEntries(new URL(href, "https://erigo.test").searchParams), actives);
}

for (const [type, document] of [["appel_offres", "offre"], ["enquete", "lettre"]] as const) {
  test(`Gardé → fiche → ${document} → fiche → Gardé conserve la sélection de A sur l'appareil de B`, () => {
    const depart = lienChantier({ projectId: "p1", quoteId: null, entreprises: [A] }, "chantiers:garde", A, { type, note: 4 })!;
    const fiche = lireLien(depart);
    const aller = lienLettreOffre("p1", A, document === "offre", fiche);
    const suite = `?depuis=chantiers%3Agarde&type=${type}&note=4&entreprise=${A}`;
    assert.equal(aller, `/chantiers/p1/${document}/${A}${suite}`);
    const retour = retourLettreOffre("p1", undefined, lireLien(aller));
    assert.deepEqual(retour, { href: `/chantiers/p1${suite}`, label: "le chantier" });
    const retrouvee = lireLien(retour.href);
    assert.equal(entrepriseAffichee(retrouvee.lien, B), A);
    // La page précédente est le document. L'adresse de la flèche suffit, même si le chantier a changé d'étape.
    assert.deepEqual(retourDeFiche(retrouvee, { etape: "contacte", horsRail: null }, lieu), {
      href: `/chantiers?etape=garde&type=${type}&note=4&entreprise=${A}`, label: "Chantiers", arriere: true,
    });
  });
}

test("« Toutes » reste explicite après une lettre d'entreprise, y compris depuis une commune", () => {
  const fiche = lireNavigationFiche({ depuis: "chantiers:commune", type: "enquete", note: "3", entreprise: "toutes" }, actives);
  const lettre = lienLettreOffre("p1", A, false, fiche);
  const retour = retourLettreOffre("p1", undefined, lireLien(lettre));
  const retrouvee = lireLien(retour.href);
  assert.equal(entrepriseAffichee(retrouvee.lien, B), null);
  assert.equal(retourDeFiche(retrouvee, null, lieu).href, "/chantiers?commune=Gen%C3%A8ve&canton=GE&type=enquete&note=3&entreprise=toutes");
});

test("ni la pagination ni l'entreprise du document ne remplacent les filtres de la liste", () => {
  const recherche = { depuis: ["chantiers:ecarte", "accueil"], entreprise: [A.toUpperCase(), B], note: ["3", "4"], ...pagination };
  const fiche = lireNavigationFiche(recherche, actives);
  assert.equal(lienLettreOffre("p1", B, true, fiche), `/chantiers/p1/offre/${B}?depuis=chantiers%3Aecarte&note=3&entreprise=${A}`);
  const retour = retourLettreOffre("p1", undefined, fiche);
  assert.equal(retour.href, `/chantiers/p1?depuis=chantiers%3Aecarte&note=3&entreprise=${A}`);
  assert.equal(retourDeFiche(lireLien(retour.href), null, lieu).href, `/chantiers?liste=ecarte&note=3&entreprise=${A}`);
});

test("seul le lien d'une autre entreprise demande de vérifier les entreprises actives", () => {
  for (const entreprise of [undefined, "toutes", "inconnue", A.toUpperCase(), [A, B]]) {
    assert.equal(autreEntrepriseDuLien({ entreprise }, A), false);
  }
  assert.equal(autreEntrepriseDuLien({ entreprise: [B, A] }, A), true);
});

test("les paramètres inconnus, les types répétés et les entreprises inactives ne suivent pas le lien", () => {
  const fiche = lireNavigationFiche({ depuis: "chantiers:garde&apres=cle", type: ["enquete", "appel_offres"], note: "5", entreprise: A }, [{ id: B }]);
  assert.equal(lienLettreOffre("p1", A, true, fiche), `/chantiers/p1/offre/${A}`);
  assert.equal(retourLettreOffre("p1", undefined, fiche).href, "/chantiers/p1");
  assert.equal(entrepriseAffichee(fiche.lien, B), B);
});

test("une liste qui ouvre directement la lettre ou l'offre garde son retour sûr", () => {
  const fiche = lireNavigationFiche({ depuis: "accueil" }, actives);
  const direct = "/lettres-et-offres?famille=a_relancer&depuis=liste";
  assert.deepEqual(retourLettreOffre("p1", direct, fiche), { href: direct, label: "la liste" });
  assert.deepEqual(retourLettreOffre("p1", "//autre.test", fiche), { href: "/chantiers/p1?depuis=accueil", label: "le chantier" });
});

test("le tour, la recherche, l'accueil et les fiches d'architecte gardent leur destination", () => {
  for (const [depuis, href] of [["tour", "/tour"], ["recherche", "/chercher"], ["accueil", "/"], [`architecte:${A}`, `/architectes/${A}`]]) {
    const retour = retourLettreOffre("p1", undefined, lireNavigationFiche({ depuis }, actives));
    const fleche = retourDeFiche(lireLien(retour.href), null, lieu);
    assert.equal(fleche.href, href);
    assert.equal(fleche.marque, depuis === "recherche" ? "recherche:retour" : undefined);
  }
});
