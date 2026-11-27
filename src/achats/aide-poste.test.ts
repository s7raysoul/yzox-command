import assert from "node:assert/strict";
import { test } from "node:test";
import { annulationPossible, articleDuVoisin, choisirVoisin, cleDeCalcul, coutParUnite, etatDuCalcul, memeUnite, quantiteDuPoste, quantiteValable } from "./aide-poste";
import type { ArticleVu, LienVu, PosteAvecLien } from "./poste-materiel";
import { coteDistinctive, quantiteDite } from "./poste-sans-prix";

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

// ——— Seconde relecture : la quantité du voisin n'écrase jamais ce que dit la désignation du poste ———

function plaque(id: string, designation: string, prix: number): ArticleVu {
  return { ...article(id, designation, prix, -30), complement: null, achats: 3, dernier_le: "2026-10-01", lignes: [{ prix, rabais_pct: -30, le: "2026-10-01" }] };
}
const P125 = plaque("p125", "Fermacell plaque 12.5 mm", 12);
const P15 = plaque("p15", "Fermacell plaque 15 mm", 14);
const LIEN_P125 = (quantite: number) => lien(P125, { quantite, designationConfirmee: "Cloison fibres-gypse 12.5 mm, une plaque par face" });
const VOISIN_125 = (designation: string, quantite: number) => [poste("v", designation, "m2", 70, LIEN_P125(quantite))];
const calcul = (posteDesignation: string, nouveau: ArticleVu, quantiteRegles: number | null, biblio: PosteAvecLien[]) => {
  const p = { designation: posteDesignation, unit: "m2" };
  const { choisi } = choisirVoisin(p, biblio, "v");
  return etatDuCalcul({ poste: p, choisi, nouveau: { article: nouveau, quantite: { nombre: quantiteRegles, origine: "regles" } }, prixPayes: new Map([[P125.cle, P125], [P15.cle, P15]]), aujourdhui: "2026-11-27" });
};

test("rejeu 1 : « 2 plaques par face » (4) contre un voisin à « une plaque par face » (2) : la désignation du poste l'emporte, 102.00, pas 74.00 « Proche »", () => {
  assert.equal(quantiteDite("Cloison fibres-gypse 15 mm, 2 plaques par face"), 4);
  assert.equal(quantiteDite("Cloison fibres-gypse 12.5 mm, une plaque par face"), 2);
  assert.equal(quantiteDite("Cloison Fermacell 15 mm"), null);
  const e = calcul("Cloison fibres-gypse 15 mm, 2 plaques par face", P15, 4, VOISIN_125("Cloison fibres-gypse 12.5 mm, une plaque par face", 2));
  assert.ok(e.sorte === "calcul" && e.proposition.propose);
  assert.equal(e.quantite, 4);
  assert.equal(e.origine, "designation");
  // 70 − 2 × 12 + 4 × 14 = 102.
  assert.equal(e.proposition.prix, 102);
});

test("rejeu 2 : le même article, mais 2 plaques par face (4) contre une (2) : le calcul ordinaire (94), jamais le prix du voisin tel quel", () => {
  const e = calcul("Cloison fibres-gypse 12.5 mm, 2 plaques par face", P125, 4, VOISIN_125("Cloison fibres-gypse 12.5 mm, une plaque par face", 2));
  assert.ok(e.sorte === "calcul" && e.proposition.propose);
  assert.equal(e.proposition.memeMateriel, false);
  assert.equal(e.quantite, 4);
  // 70 − 2 × 12 + 4 × 12 = 94.
  assert.equal(e.proposition.prix, 94);
});

test("rejeu 3 : un doublage (1 plaque) contre une cloison (une plaque par face, 2) : la quantité du voisin n'est pas reprise", () => {
  assert.equal(quantiteDite("Doublage fibres-gypse 15 mm, 1 plaque, sur ossature"), 1);
  const e = calcul("Doublage fibres-gypse 15 mm, 1 plaque, sur ossature", P15, 1, VOISIN_125("Cloison fibres-gypse 12.5 mm, une plaque par face", 2));
  assert.ok(e.sorte === "calcul");
  assert.equal(e.quantite, 1);
  assert.notEqual(e.origine, "voisin");
});

test("quantité reprise du voisin quand les deux désignations sont muettes : toujours « À vérifier », avec la raison ; dite par les deux et égale : pas de remarque", () => {
  const muet = calcul("Cloison Fermacell 15 mm", P15, 1, VOISIN_125("Cloison Fermacell 12.5 mm", 2));
  assert.ok(muet.sorte === "calcul" && muet.proposition.propose);
  assert.equal(muet.origine, "voisin");
  assert.equal(muet.quantite, 2);
  assert.equal(muet.proposition.confiance, "à vérifier");
  assert.ok(muet.proposition.remarques.some((r) => /Quantité reprise de votre poste voisin/.test(r)));
  // Le poste ne dit rien, le voisin dit « une plaque par face » (2) : la quantité du voisin, à vérifier, jamais « Proche ».
  const court = calcul("Cloison Fermacell 15 mm", P15, 1, VOISIN_125("Cloison fibres-gypse 12.5 mm, une plaque par face", 2));
  assert.ok(court.sorte === "calcul" && court.proposition.propose);
  assert.equal(court.origine, "voisin");
  assert.equal(court.quantite, 2);
  assert.equal(court.proposition.confiance, "à vérifier");
  assert.ok(court.proposition.remarques.some((r) => /Quantité reprise de votre poste voisin/.test(r)));
  const dits = calcul("Cloison fibres-gypse 15 mm, une plaque par face", P15, 2, VOISIN_125("Cloison fibres-gypse 12.5 mm, une plaque par face", 2));
  assert.ok(dits.sorte === "calcul" && dits.proposition.propose);
  assert.equal(dits.origine, "voisin");
  assert.ok(dits.proposition.remarques.every((r) => !/Quantité reprise/.test(r)));
});

test("d : sous un poste proposé, ce qui le distingue (une seule épaisseur lue), jamais deux valeurs", () => {
  assert.equal(coteDistinctive({ designation: LAINE(60) }, { designation: LAINE(140) }), "Épaisseur 140 mm (ce poste : 60 mm)");
  assert.equal(coteDistinctive({ designation: "Isolation laine 60 mm" }, { designation: "Isolation thermique en panneaux EPS λD 0.036, 2 couches 2x120 mm (240 mm), pose libre" }), null);
  assert.equal(coteDistinctive({ designation: "Travaux en régie" }, { designation: "Régie charpentier" }), null);
  // Un poste sans matière reconnue, ou d'une autre matière : son nombre n'est pas une épaisseur du poste à chiffrer.
  for (const autre of ["Fixation des plaques, vis 35 mm", "Bande de raccord 100 mm", "Joint silicone 10 mm", "Cloison en plaques fibres-gypse 12.5 mm"]) {
    assert.equal(coteDistinctive({ designation: "Isolation laine minérale épaisseur 200 mm" }, { designation: autre }), null, autre);
  }
  const { liste } = choisirVoisin({ designation: "Isolation laine minérale 60 mm", unit: "m2" }, BIBLIO);
  assert.ok(liste.some((p) => p.cote === "Épaisseur 140 mm (ce poste : 60 mm)"));
});

// ——— Troisième passe ———

const OSB = (ep: number) => `Panneaux OSB/3 épaisseur ${ep} mm, posés cloués/vissés sur ossature`;
function panneau(id: string, designation: string, prix: number): ArticleVu {
  return { ...article(id, designation, prix, -40), complement: null, achats: 3, dernier_le: "2026-10-01", lignes: [{ prix, rabais_pct: -40, le: "2026-10-01" }] };
}
const O18 = panneau("o18", "OSB-3 EGGER 18 mm", 13);
const O25 = panneau("o25", "OSB-3 EGGER 25 mm", 16);
const calculOsb = (quantiteLien: number) => {
  const p = { designation: OSB(25), unit: "m2" };
  const biblio = [poste("v", OSB(18), "m2", 33.6, lien(O18, { quantite: quantiteLien }))];
  const { choisi } = choisirVoisin(p, biblio, "v");
  return etatDuCalcul({ poste: p, choisi, nouveau: { article: O25, quantite: { nombre: 1, origine: "regles" } }, prixPayes: new Map([[O18.cle, O18], [O25.cle, O25]]), aujourdhui: "2026-11-27" });
};

test("1 : la quantité reprise du voisin n'est signalée que si elle diffère de ce que l'écran aurait pris sans lui ; « Proche » redevient possible", () => {
  // OSB 25 mm (muet) depuis l'OSB 18 mm (muet) relié à 1 m² par m² : 1, comme sans voisin, pas de remarque, rien d'autre ne cloche.
  const un = calculOsb(1);
  assert.ok(un.sorte === "calcul" && un.proposition.propose);
  assert.equal(un.origine, "voisin");
  assert.ok(un.proposition.remarques.every((r) => !/Quantité reprise/.test(r)), JSON.stringify(un.proposition.remarques));
  assert.equal(un.proposition.confiance, "proche");
  // Relié à 2 : la quantité reprise diffère, « À vérifier », mais la raison n'est pas la première quand une raison de prix existe.
  const deux = calculOsb(2);
  assert.ok(deux.sorte === "calcul" && deux.proposition.propose);
  assert.equal(deux.proposition.confiance, "à vérifier");
  assert.ok(deux.proposition.remarques.some((r) => /Quantité reprise/.test(r)));
  const avecPrix = calcul("Cloison Fermacell 15 mm", { ...P15, lignes: [{ prix: 14, rabais_pct: -20, le: "2026-10-01" }] }, 1, VOISIN_125("Cloison Fermacell 12.5 mm", 2));
  assert.ok(avecPrix.sorte === "calcul" && avecPrix.proposition.propose);
  assert.match(avecPrix.proposition.remarques[0], /pas été payés au même rabais/);
  assert.ok(avecPrix.proposition.remarques.slice(1).some((r) => /Quantité reprise/.test(r)));
});

test("2 : la ligne « Pour ce poste » dit les deux coûts quand le prix a varié, et jamais un autre prix que celui du calcul sans le dire", () => {
  const varie = { dernier_prix: 20.75, prix_min: 13.4875, prix_max: 20.75, unite: "M2", monnaie: "CHF" };
  assert.equal(coutParUnite(varie, 4, "m2"), "4 m² × de 13.49 à 20.75 = de 53.95 à 83.00 CHF par m²");
  assert.equal(coutParUnite(varie, 4, "m2", 13.4875), "4 m² × de 13.49 à 20.75 = de 53.95 à 83.00 CHF par m²");
  const stable = { dernier_prix: 14.1, prix_min: 13.5, prix_max: 14.1, unite: "M2", monnaie: "CHF" };
  assert.equal(coutParUnite(stable, 2, "m2"), "2 m² × 14.10 = 28.20 CHF par m²");
  assert.equal(coutParUnite(stable, 2, "m2", 13.5), "2 m² × 13.50 = 27.00 CHF par m² (le prix du calcul ; dernier prix payé : 14.10)");
  assert.equal(coutParUnite(stable, 1, "m2"), null);
  assert.equal(coutParUnite(stable, 1, "m2", 13.5), "1 m² × 13.50 = 13.50 CHF par m² (le prix du calcul ; dernier prix payé : 14.10)");
});

test("4 : un lattage d'abord parmi les lattages, au plus près de sa section ; seuls les postes du même ouvrage se proposent d'un appui", () => {
  const biblio = [
    poste("c1", "Contre-lattage épicéa/sapin 45x50 mm, entraxe 600 à 700 mm, cloué sur bois", "m2", 13),
    poste("c2", "Contre-lattage épicéa/sapin 50x80 mm (lame d'air renforcée), entraxe 600 à 700 mm", "m2", 15.15),
    poste("l1", "Lattage épicéa/sapin 24x48 mm pour tuiles à emboîtement en terre cuite, entraxe 341 à 370 mm", "m2", 10.05),
  ];
  const { liste } = choisirVoisin({ designation: "Lattage 27/60 mm pour tuiles", unit: "m2" }, biblio);
  assert.equal(liste[0].id, "l1");
  assert.deepEqual(liste.filter((p) => p.memeOuvrage).map((p) => p.id), ["l1"]);
  const cloisons = [
    poste("fg", "Cloison en plaques fibres-gypse 12.5 mm (type fermacell / Rigidur), 1 plaque par face, laine minérale 60 mm", "m2", 94.05),
    poste("iso", "Isolation en laine minérale 60 mm posée dans cloison ou contre-cloison sur ossature métallique", "m2", 10.85),
  ];
  const c = choisirVoisin({ designation: "Cloison Fermacell 15 mm", unit: "m2" }, cloisons).liste;
  assert.deepEqual(c.filter((p) => p.memeOuvrage).map((p) => p.id), ["fg"]);
});

test("5 : « Même épaisseur (25 mm) », la section pour une latte (jamais un entraxe pris pour une épaisseur), rien dans le doute", () => {
  assert.equal(coteDistinctive({ designation: "OSB 25 mm sur solivage" }, { designation: OSB(25) }), "Même épaisseur (25 mm)");
  assert.equal(
    coteDistinctive({ designation: "Lattage 27x60 mm pour tuiles" }, { designation: "Lattage épicéa/sapin 24x48 mm pour ardoises fibres-ciment en pose double, entraxe des lattes 240 mm, cloué sur bois" }),
    "Section 24x48 mm (ce poste : 27x60 mm)",
  );
  assert.equal(coteDistinctive({ designation: "Lattage 27x60 mm" }, { designation: "Lattage 27x60 mm, entraxe 350 mm" }), "Même section (27x60 mm)");
  assert.equal(coteDistinctive({ designation: "Lattage pour tuiles" }, { designation: "Lattage pour ardoises, entraxe des lattes 240 mm" }), null);
});

test("deux résultats : un seul quand le prix n'a pas varié, ou que le dernier prix payé n'est pas plus haut", () => {
  const un = calculOsb(1);
  assert.ok(un.sorte === "calcul" && un.proposition.propose && un.proposition.avecDernier === null);
  const plusBas = { ...P15, dernier_prix: 10, prix_min: 10, prix_max: 14, lignes: [{ prix: 10, rabais_pct: null, le: "2026-11-01" }, { prix: 14, rabais_pct: -30, le: "2026-10-01" }] };
  const e = calcul("Cloison fibres-gypse 15 mm, une plaque par face", plusBas, 2, VOISIN_125("Cloison fibres-gypse 12.5 mm, une plaque par face", 2));
  assert.ok(e.sorte === "calcul" && e.proposition.propose);
  assert.equal(e.proposition.avecDernier, null);
});
