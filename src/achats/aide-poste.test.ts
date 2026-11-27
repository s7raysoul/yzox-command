import assert from "node:assert/strict";
import { test } from "node:test";
import { annulationPossible, articleDuVoisin, choisirVoisin, cleDeCalcul, etatDuCalcul, memeUnite, quantiteDuPoste, quantiteValable } from "./aide-poste";
import type { ArticleVu, LienVu, PosteAvecLien } from "./poste-materiel";

// Des désignations telles qu'on les lit dans la bibliothèque de référence et sur les factures, des prix arrondis : rien de ce
// fichier ne va en base.

const LAINE = (ep: number) =>
  `Isolation thermique entre chevrons ou montants d'ossature, panneaux/feutres de laine minérale autoserrants, lambda D max. 0.036 W/mK, RF1, épaisseur ${ep} mm, y compris coupes et ajustements`;

const k = (a: string) => ({ f: "getaz-miauton sa", a: `n:${a}`, u: "m2", m: "CHF" });

function article(id: string, designation: string, prix: number, rabais: number): ArticleVu {
  return {
    k: k(id),
    cle: JSON.stringify(["getaz-miauton sa", `n:${id}`, "m2", "CHF"]),
    numero: id,
    fournisseur: "Gétaz-Miauton SA",
    designation,
    complement: "125x60 cm Isover",
    unite: "M2",
    monnaie: "CHF",
    dernier_prix: prix,
    dernier_le: "2026-08-19",
    prix_min: prix,
    prix_max: prix,
    achats: 2,
    sorte: "paye",
    lignes: [{ prix, rabais_pct: rabais, le: "2026-08-19" }],
  };
}
const PBM60 = article("60", "PBM 030 ép. 60 mm panneau", 11.35, -52);
const PBM140 = article("140", "PBM 030 ép. 140 mm panneau", 25.63, -52);

function lien(a: ArticleVu, p: Partial<LienVu> = {}): LienVu {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    etat: "lie",
    k: a.k,
    quantite: 1,
    article: { fournisseur: a.fournisseur, numero: a.numero, designation: a.designation, complement: a.complement, unite: a.unite },
    articleEtat: "paye",
    dernierPrix: a.dernier_prix,
    dernierLe: a.dernier_le,
    designationConfirmee: LAINE(140),
    uniteConfirmee: "m2",
    ...p,
  };
}

const poste = (id: string, designation: string, unite: string | null, prix: number | null, l: LienVu | null = null): PosteAvecLien => ({ id, designation, unite, cfc: null, prix, lien: l });

const BIBLIO = [
  poste("p100", LAINE(100), "m2", 28.75),
  poste("p140", LAINE(140), "m2", 32, lien(PBM140)),
  poste("osb", "Panneaux OSB/3 épaisseur 15 mm, posés cloués/vissés", "m2", 32.2),
  poste("m", LAINE(140), "m", 5),
  poste("sans", LAINE(160), "m2", null),
];
const POSTE = { designation: LAINE(60), unit: "m2" };

test("voisins : même unité et un prix ; les proches d'abord, puis les autres de même unité ; le choix du patron passe devant", () => {
  assert.deepEqual(memeUnite(POSTE, BIBLIO).map((p) => p.id), ["p100", "p140", "osb"]);
  const { liste, choisi } = choisirVoisin(POSTE, BIBLIO);
  assert.deepEqual(liste.map((p) => [p.id, p.proche]), [["p100", true], ["p140", true], ["osb", false]]);
  assert.equal(choisi?.poste.id, "p100");
  assert.equal(liste[1].lien?.designation, "PBM 030 ép. 140 mm panneau");
  // Le patron prend un autre poste : il est le voisin, avec sa ressemblance ; un poste d'une autre unité ne peut pas l'être.
  assert.equal(choisirVoisin(POSTE, BIBLIO, "p140").choisi?.voisin.score, 1);
  assert.ok(choisirVoisin(POSTE, BIBLIO, "osb").choisi!.voisin.score < 0.85);
  assert.equal(choisirVoisin(POSTE, BIBLIO, "m").choisi?.poste.id, "p100");
  // Sans unité reconnue : aucun voisin.
  assert.equal(choisirVoisin({ designation: LAINE(60), unit: "rl" }, BIBLIO).choisi, null);
});

test("où en est le calcul : sans voisin, à relier, à confirmer, sans prix payé, puis le calcul", () => {
  const nouveau = { article: PBM60, quantite: { nombre: 1, origine: "regles" as const } };
  const prix = new Map([[PBM140.cle, PBM140], [PBM60.cle, PBM60]]);
  const auj = "2026-11-27";
  assert.equal(etatDuCalcul({ poste: POSTE, choisi: null, nouveau, prixPayes: prix, aujourdhui: auj }).sorte, "sans_voisin");
  // Le plus proche (100 mm) n'a pas de matériel retenu : la question, rien à lire de plus.
  const c100 = choisirVoisin(POSTE, BIBLIO).choisi;
  assert.equal(articleDuVoisin(c100), null);
  assert.deepEqual(etatDuCalcul({ poste: POSTE, choisi: c100, nouveau, prixPayes: prix, aujourdhui: auj }), { sorte: "a_relier", voisin: "p100" });
  // Le voisin 140 relié : le calcul, 32.00 − 25.63 + 11.35 = 17.72, arrondi à 17.70.
  const c140 = choisirVoisin(POSTE, BIBLIO, "p140").choisi;
  assert.deepEqual(articleDuVoisin(c140), PBM140.k);
  const e = etatDuCalcul({ poste: POSTE, choisi: c140, nouveau, prixPayes: prix, aujourdhui: auj });
  assert.ok(e.sorte === "calcul" && e.proposition.propose && e.proposition.prix === 17.7);
  // Un lien « à confirmer » (le poste a changé) ne sert pas au calcul ; un article sans prix payé non plus.
  const aConfirmer = [poste("p140", LAINE(140), "m2", 32, lien(PBM140, { etat: "a_confirmer" }))];
  const cc = choisirVoisin(POSTE, aConfirmer, "p140").choisi;
  assert.equal(articleDuVoisin(cc), null);
  assert.equal(etatDuCalcul({ poste: POSTE, choisi: cc, nouveau, prixPayes: prix, aujourdhui: auj }).sorte, "a_confirmer");
  const sansPrix = [poste("p140", LAINE(140), "m2", 32, lien(PBM140, { articleEtat: "propose", dernierPrix: null }))];
  const cs = choisirVoisin(POSTE, sansPrix, "p140").choisi;
  assert.equal(articleDuVoisin(cs), null);
  assert.equal(etatDuCalcul({ poste: POSTE, choisi: cs, nouveau, prixPayes: prix, aujourdhui: auj }).sorte, "sans_prix");
  // Relié, mais ses prix payés n'ont pas été rendus (document retiré entre-temps) : pas de calcul.
  assert.equal(etatDuCalcul({ poste: POSTE, choisi: c140, nouveau, prixPayes: new Map([[PBM60.cle, PBM60]]), aujourdhui: auj }).sorte, "sans_prix");
});

test("quantité tapée : de plus de 0 à 1000, 6 décimales au plus, virgule permise", () => {
  assert.equal(quantiteValable("2"), 2);
  assert.equal(quantiteValable("0,5"), 0.5);
  assert.equal(quantiteValable(" 0.028 "), 0.028);
  assert.equal(quantiteValable("0"), null);
  assert.equal(quantiteValable("1001"), null);
  assert.equal(quantiteValable("1.1234567"), null);
  assert.equal(quantiteValable("-1"), null);
  assert.equal(quantiteValable("deux"), null);
  assert.equal(quantiteValable(""), null);
});

// ——— Corrections après relecture (A1, A5, B1, C6, C7) ———

test("A1, A5 : la quantité du poste — celle du patron, sinon celle du voisin (même sorte de matériel), sinon la désignation, sinon 1 dans la même unité, sinon rien", () => {
  const vous = { nombre: 3, origine: "vous" as const };
  const regles = (n: number | null) => ({ nombre: n, origine: "regles" as const });
  const voisin = { quantite: 2, uniteArticle: "M2" };
  assert.deepEqual(quantiteDuPoste({ demandee: vous, uniteArticle: "M2", unitePoste: "m2", voisin }), { nombre: 3, origine: "vous" });
  // Le voisin compte 2 m² de plaque par m², l'article du poste se compte aussi au m² : 2, comme lui.
  assert.deepEqual(quantiteDuPoste({ demandee: regles(1), uniteArticle: "m²", unitePoste: "m2", voisin }), { nombre: 2, origine: "voisin" });
  // Le voisin compte au mètre, l'article du poste au m² : pas la même sorte, la désignation compte.
  assert.deepEqual(quantiteDuPoste({ demandee: regles(2), uniteArticle: "M2", unitePoste: "m2", voisin: { quantite: 2.9, uniteArticle: "ML" } }), { nombre: 2, origine: "designation" });
  assert.deepEqual(quantiteDuPoste({ demandee: regles(null), uniteArticle: "M2", unitePoste: "m2", voisin: null }), { nombre: 1, origine: "defaut" });
  // Une latte au mètre pour un poste au m², rien de dit, pas de voisin de même sorte : on demande, on ne devine pas.
  assert.equal(quantiteDuPoste({ demandee: regles(null), uniteArticle: "ML", unitePoste: "m2", voisin: { quantite: 1, uniteArticle: "M2" } }), null);
  assert.equal(quantiteDuPoste({ demandee: regles(null), uniteArticle: "PCE", unitePoste: "m2", voisin: null }), null);
  // Et le calcul le dit : « quantite_a_dire » plutôt qu'un 1 inventé.
  const latte = { ...PBM60, k: k("latte"), cle: "latte", unite: "ML" };
  const prix = new Map([[PBM140.cle, PBM140]]);
  const c140 = choisirVoisin(POSTE, BIBLIO, "p140").choisi;
  assert.deepEqual(etatDuCalcul({ poste: POSTE, choisi: c140, nouveau: { article: latte, quantite: regles(null) }, prixPayes: prix, aujourdhui: "2026-11-27" }), { sorte: "quantite_a_dire", voisin: "p140" });
});

test("B1 : la liste des voisins se range par ressemblance (matière, épaisseur), les postes au matériel retenu d'abord à égalité, jamais par l'alphabet", () => {
  const biblio = [
    poste("bardage", "Bardage bois épicéa ajouré, lames 27 mm, y compris lattage", "m2", 85),
    poste("osb12", "Panneaux OSB/3 épaisseur 12 mm, posés cloués/vissés sur ossature, chevrons ou solivage, y compris coupes et fixations", "m2", 30.6),
    poste("osb25", "Panneaux OSB/3 épaisseur 25 mm rainés-crêtés (plancher), posés cloués/vissés sur ossature, chevrons ou solivage, y compris coupes et fixations", "m2", 36.9),
    poste("osb15", "Panneaux OSB/3 épaisseur 15 mm, posés cloués/vissés sur ossature, chevrons ou solivage, y compris coupes et fixations", "m2", 32.2),
    poste("3plis", "Panneaux 3 plis épicéa 19 mm rainés-crêtés, posés vissés sur ossature ou solivage, y compris coupes et fixations", "m2", 55.2),
  ];
  const { liste, choisi } = choisirVoisin({ designation: "OSB 25 mm sur solivage", unit: "m2" }, biblio);
  // Le choix tout seul reste strict : aucun voisin pour une désignation si courte.
  assert.equal(choisi, null);
  assert.deepEqual(liste.slice(0, 3).map((p) => p.id), ["osb25", "osb15", "osb12"]);
  assert.notEqual(liste[0].id, "bardage");
  // À ressemblance égale, le poste au matériel déjà retenu passe devant.
  const deux = [poste("a", "Panneaux OSB/3 épaisseur 18 mm, posés", "m2", 33), poste("b", "Panneaux OSB/3 épaisseur 18 mm, posés", "m2", 33, lien(PBM140))];
  assert.deepEqual(choisirVoisin({ designation: "OSB 18 mm", unit: "m2" }, deux).liste.map((p) => p.id), ["b", "a"]);
  // Fermacell : la cloison fibres-gypse passe devant les autres cloisons.
  const cloisons = [
    poste("platre", "Cloison légère type 100 mm sur ossature CW 75 / UW 75, 1 plaque standard 12.5 mm par face, laine minérale 60 mm, joints Q2", "m2", 80.6),
    poste("fg", "Cloison en plaques fibres-gypse 12.5 mm (type fermacell / Rigidur), ossature CW 75 / UW 75, 1 plaque par face, laine minérale 60 mm", "m2", 94.05),
  ];
  assert.equal(choisirVoisin({ designation: "Cloison Fermacell 15 mm", unit: "m2" }, cloisons).liste[0].id, "fg");
});

test("C6 : un résultat calculé pour une ancienne saisie a une autre clé (il ne se prend pas)", () => {
  const base = { companyId: "c", designation: "Cloison Fermacell 15 mm", unite: "m2", k: k("15"), quantite: { nombre: 2, origine: "vous" as const }, voisinId: null };
  const cle = cleDeCalcul(base);
  assert.equal(cleDeCalcul({ ...base }), cle);
  assert.notEqual(cleDeCalcul({ ...base, designation: "Cloison Fermacell 18 mm" }), cle);
  assert.notEqual(cleDeCalcul({ ...base, quantite: { nombre: 1, origine: "vous" } }), cle);
  assert.notEqual(cleDeCalcul({ ...base, k: k("18") }), cle);
  assert.notEqual(cleDeCalcul({ ...base, voisinId: "v" }), cle);
});

test("C7 : « Annuler » après « Retenir » ne se propose que s'il remet exactement l'état d'avant", () => {
  assert.equal(annulationPossible(null), true, "un lien nouveau : on le retire");
  assert.equal(annulationPossible({ etat: "lie" }), true, "un lien remplacé : on le remet");
  assert.equal(annulationPossible({ etat: "a_confirmer" }), false, "un lien « à confirmer » repris : la base l'a effacé");
});
