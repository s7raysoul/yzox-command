import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arrondi5,
  articlesPourLePoste,
  bornesDuPrix,
  calculer,
  chercherArticles,
  materielDuLien,
  quantiteLue,
  rechercheDuPoste,
  sansMateriel,
  uniteAu,
  uniteDite,
  unitesEgales,
  voisinChoisi,
  famillesDe,
  garder,
  lireCotes,
  memeGamme,
  partieDe,
  plaquesParUnite,
  prixComparables,
  proposerPrix,
  trouverMateriel,
  uniteCanonique,
  voisins,
  type ArticleAchat,
  type PosteBiblio,
} from "./poste-sans-prix";

// Des désignations telles qu'on les lit dans la bibliothèque de référence et sur les factures (textes réels), des prix
// arrondis : rien de ce fichier ne va en base.

const AUJ = "2026-11-26";

function article(p: Partial<ArticleAchat> & Pick<ArticleAchat, "cle" | "designation" | "unite" | "dernier_prix">): ArticleAchat {
  return {
    fournisseur: "Gétaz-Miauton SA",
    complement: null,
    monnaie: "CHF",
    dernier_le: "2026-08-19",
    prix_min: p.dernier_prix,
    prix_max: p.dernier_prix,
    achats: 2,
    sorte: "paye",
    ...p,
  };
}

const PBM60 = article({ cle: "pbm60", designation: "PBM 030 ép. 60 mm panneau", complement: "125x60 cm Isover 80PAN", unite: "M2", dernier_prix: 11.35, lignes: [{ prix: 11.35, rabais_pct: -52, le: "2026-08-19" }] });
const PBM140 = article({ cle: "pbm140", designation: "PBM 030 ép. 140 mm panneau", complement: "125x60 cm Isover 8PAN", unite: "M2", dernier_prix: 25.63, lignes: [{ prix: 25.63, rabais_pct: -52, le: "2026-08-19" }] });
const PBM200 = article({ cle: "pbm200", designation: "PBM 030 ép. 200 mm panneau", complement: "125x60 cm Isover", unite: "M2", dernier_prix: 36.22, lignes: [{ prix: 36.22, rabais_pct: -52, le: "2026-08-19" }] });
const UNIROLL200 = article({ cle: "uni200", designation: "Uniroll 034 EP 200 mm Rl", complement: "2,20x1,20 m Isover", unite: "M2", dernier_prix: 18.28, lignes: [{ prix: 18.28, rabais_pct: -52, le: "2026-08-19" }] });
const OSB15 = article({ cle: "osb15", designation: "OSB-3 PP R+C EGGER NON PONCE", complement: "S/FORMALDEHIDE 15MM 2500X675MM 72PAN", unite: "M2", dernier_prix: 11.38, achats: 1, lignes: [{ prix: 11.38, rabais_pct: -65, le: "2026-09-02" }] });
const OSB25 = article({ cle: "osb25", designation: "OSB-3 PP R+C EGGER NON PONCE", complement: "S/FORMALDEHIDE 25MM 2500X675MM 95PAN", unite: "M2", dernier_prix: 12.17, achats: 1, lignes: [{ prix: 12.17, rabais_pct: -78, le: "2026-07-27" }] });
const FERMA125 = article({ cle: "f125", designation: "Fermacell 12,5mm Art 71324", complement: "avec bordure TB 1000x1250mm 200PAN", unite: "M2", dernier_prix: 11.8, achats: 1, lignes: [{ prix: 11.8, rabais_pct: -26, le: "2026-08-19" }] });
const FERMA15 = article({
  cle: "f15",
  designation: "FERMACELL 15MM ART 72101",
  complement: "1500X1000MM 100PAN",
  unite: "M2",
  dernier_prix: 20.75,
  dernier_le: "2026-10-14",
  prix_min: 13.49,
  prix_max: 20.75,
  lignes: [
    { prix: 20.75, rabais_pct: null, le: "2026-10-14" },
    { prix: 13.49, rabais_pct: -35, le: "2026-07-29" },
  ],
});
const EPS_FACADE = article({ cle: "eps60", designation: "Isolant ITE Eps 20 Façade ép. 60 mm", complement: "panneau 1000 x 500 mm", unite: "M2", dernier_prix: 9.7, dernier_le: "2026-11-04" });
const EPS_PERIM = article({ cle: "eps160", designation: "Isolant ITE EPS périmétrique bleu", complement: "ép. 160 mm 1250 x 600 mm", unite: "M2", dernier_prix: 27, dernier_le: "2026-11-04" });
const DUO_VISIBLE = article({ cle: "duo", designation: "DUO/TRIO EPICEA VISIBLE", complement: "140X200X13000MM 2PCE", unite: "M3", dernier_prix: 891 });
const DUO_NON_VISIBLE = article({ cle: "duonv", designation: "DUO/TRIO NON-VISIBLE EPICEA C24", complement: "3PC100x200x13000mm", unite: "M3", dernier_prix: 545 });
const LATTE = article({ cle: "latte", designation: "Latte brute sèche à l'air sapin/épicéa", complement: "CH 27x60 mm long. 5000 mm 110PCE", unite: "ML", dernier_prix: 0.935 });
const TUILE = article({ cle: "tuile", designation: "Tuile Joran MO anthracite", complement: "301004009", unite: "PCE", dernier_prix: 2.88 });

const LAINE = (ep: number) =>
  `Isolation thermique entre chevrons ou montants d'ossature, panneaux/feutres de laine minérale autoserrants, lambda D max. 0.036 W/mK, RF1, épaisseur ${ep} mm, y compris coupes et ajustements`;
const CLOISON = (ep: string) =>
  `Cloison en plaques fibres-gypse ${ep} mm (type fermacell / Rigidur), ossature CW 75 / UW 75, 1 plaque par face, laine minérale 60 mm, joints collés/enduits Q2, hauteur jusqu'à 3.00 m`;
const poste = (id: string, designation: string, unit: string, unit_price: number | null): PosteBiblio => ({ id, designation, unit, unit_price });

test("unités : les écritures des factures et de la bibliothèque se ramènent à une forme", () => {
  assert.equal(uniteCanonique("M2"), "m2");
  assert.equal(uniteCanonique("m²"), "m2");
  assert.equal(uniteCanonique("ML"), "m");
  assert.equal(uniteCanonique("M3"), "m3");
  assert.equal(uniteCanonique("PCE"), "pce");
  assert.equal(uniteCanonique("RL"), null);
  assert.equal(uniteCanonique("PQT"), null);
});

test("familles : la première matière nommée, pas le lieu ni les accessoires", () => {
  assert.equal(famillesDe(LAINE(140))[0], "laine");
  assert.equal(famillesDe("Lattage épicéa/sapin 24x48 mm pour tuiles à emboîtement en terre cuite")[0], "latte");
  assert.deepEqual(famillesDe("Garniture ronde en acier inox CrNi pour sortie de ventilation sur couverture en tuiles"), []);
  assert.deepEqual(famillesDe("Fenêtre de toit à rotation 55x70 cm (VELUX GGL CK01) y compris cadre de raccordement et collerette de sous-toiture"), []);
  assert.deepEqual(famillesDe("Démontage de charpente existante (chevrons, pannes, solives), y compris lattage"), []);
  assert.equal(famillesDe("Panneaux isolants de sous-couverture en fibres de bois 60 mm rainés-crêtés")[0], "fibres-bois");
  assert.equal(famillesDe("Bavette (tôle d'égout) en acier inox, jusqu'à 3 plis")[0], undefined);
  assert.deepEqual(famillesDe(CLOISON("12.5")).slice(0, 2), ["fibres-gypse", "laine"]);
});

test("cotes : épaisseur, couches, section, format, λ, aspect, classe d'EPS", () => {
  assert.deepEqual(lireCotes(LAINE(200)).epaisseurs, [200]);
  assert.deepEqual(lireCotes(LAINE(200)).lambda, { valeur: 0.036, max: true });
  assert.deepEqual(lireCotes("FERMACELL 12,5MM ART 71002 1500X1000MM").epaisseurs, [12.5]);
  assert.deepEqual(lireCotes("FERMACELL 12,5MM ART 71002 1500X1000MM").formats, [[1000, 1500]]);
  const eps = lireCotes("Isolation de toiture plate en panneaux EPS (qualité de base type EPS 20) 2 couches 2x150 mm (300 mm), pose libre");
  assert.equal(eps.couches, 2);
  assert.deepEqual(eps.epaisseurs, [150]);
  assert.equal(eps.classeEps, 20);
  const duo = lireCotes("DUO/TRIO EPICEA NON VISIBLE 60X100X13000MM 6PCE");
  assert.deepEqual(duo.sections, [[60, 100]]);
  assert.equal(duo.aspect, "non-visible");
  assert.equal(lireCotes("Chevrons en bois massif C24 apparents rabotés, section 100x200 mm").aspect, "visible");
  assert.deepEqual(lireCotes("PBM 030 ép. 140 mm panneau 125x60 cm").lambda, { valeur: 0.03, max: false });
  // Les fourchettes et les cotes qui ne sont pas des épaisseurs ne comptent pas.
  assert.deepEqual(lireCotes("Lambris en lames épicéa, épaisseur env. 20 mm, largeur 90 à 115 mm").epaisseurs, [20]);
  assert.deepEqual(lireCotes("Contre-lattage 45x50 mm, entraxe 600 à 700 mm").epaisseurs, []);
});

test("une cloison : la partie qui parle de la plaque, et le nombre de plaques écrit", () => {
  assert.deepEqual(lireCotes(partieDe(CLOISON("12.5"), "fibres-gypse")).epaisseurs, [12.5]);
  assert.equal(plaquesParUnite(CLOISON("12.5")), 2);
  assert.equal(plaquesParUnite("Cloison légère sur ossature CW 50, 2 x 2 plaques standard 12.5 mm par face, laine minérale 40 mm"), 4);
  assert.equal(plaquesParUnite("Contre-cloison (doublage) sur ossature CW 50, 2 plaques standard 12.5 mm, laine minérale 40 mm"), 2);
  assert.equal(plaquesParUnite("Contre-cloison sur ossature CW 50, 1 plaque standard 12.5 mm"), 1);
});

test("matériel : mêmes cotes, même unité, sinon rien ; plusieurs prix possibles : à choisir", () => {
  const a = [PBM60, PBM140, PBM200, UNIROLL200, OSB15, OSB25, LATTE, TUILE, EPS_FACADE];
  const t = trouverMateriel({ texte: LAINE(140), unit: "m2" }, a);
  assert.ok(t.trouve && t.materiel.article.cle === "pbm140");
  // 200 mm : deux articles, 18.28 et 36.22 : aucun n'est choisi.
  const amb = trouverMateriel({ texte: LAINE(200), unit: "m2" }, a);
  assert.ok(!amb.trouve && /2 articles possibles/.test(amb.raison));
  // OSB 12 : pas d'article de 12 mm.
  assert.ok(!trouverMateriel({ texte: "Panneaux OSB/3 épaisseur 12 mm, posés cloués", unit: "m2" }, a).trouve);
  // Un lattage au m² ne prend pas un prix de latte au mètre (combien de mètres par m² ? pas écrit).
  assert.ok(!trouverMateriel({ texte: "Contre-lattage épicéa/sapin 27x60 mm, entraxe 600 à 700 mm", unit: "m2" }, a).trouve);
  // Une couverture au m² ne prend pas un prix de tuile à la pièce.
  assert.ok(!trouverMateriel({ texte: "Couverture complète en tuiles Joran anthracite", unit: "m2" }, a).trouve);
  // La classe d'EPS dite doit être la même.
  assert.ok(!trouverMateriel({ texte: "Isolation en panneaux EPS (type EPS 30) ép. 60 mm", unit: "m2" }, a).trouve);
  // Un prix proposé n'est pas un prix payé.
  assert.ok(!trouverMateriel({ texte: LAINE(140), unit: "m2" }, a, "propose").trouve);
});

test("matériel : un bois au mètre depuis un prix au m³, par sa section écrite ; aspect visible exigé", () => {
  const t = trouverMateriel({ texte: "Chevrons, solives ou pannes en bois massif C24 apparents rabotés, section 140x200 mm", unit: "m" }, [DUO_VISIBLE, DUO_NON_VISIBLE]);
  assert.ok(t.trouve);
  assert.equal(Number(t.materiel.prix_par_unite.toFixed(2)), 24.95);
  assert.equal(t.materiel.facteur, 0.028);
  const nv = trouverMateriel({ texte: "Chevrons, solives ou pannes en bois massif C24 apparents rabotés, section 100x200 mm", unit: "m" }, [DUO_NON_VISIBLE]);
  assert.ok(!nv.trouve);
});

test("voisins : même unité, même famille, mots proches, quelque chose qui change", () => {
  const biblio = [poste("100", LAINE(100), "m2", 28.75), poste("140", LAINE(140), "m2", 32), poste("osb", "Panneaux OSB/3 épaisseur 15 mm, posés", "m2", 32.2), poste("m", LAINE(140), "m", 5)];
  const v = voisins({ designation: LAINE(200), unit: "m2" }, biblio);
  assert.deepEqual(v.map((x) => x.poste.id), ["100", "140"]);
  assert.match(v[0].change, /épaisseur 100 → 200 mm/);
  // Le même poste écrit deux fois n'est pas un voisin.
  assert.deepEqual(voisins({ designation: LAINE(140), unit: "m2" }, [poste("140", LAINE(140), "m2", 32)]), []);
});

test("gamme : mêmes mots chez le même fournisseur, seules les cotes changent", () => {
  assert.ok(memeGamme(PBM60, PBM200));
  assert.ok(memeGamme(OSB15, OSB25));
  assert.ok(!memeGamme(PBM200, UNIROLL200));
  assert.ok(!memeGamme(FERMA125, FERMA15));
  assert.ok(!memeGamme(OSB15, { ...OSB25, fournisseur: "Debrunner Acifer AG" }));
});

test("prix comparables : la paire de lignes au rabais le plus proche, pas forcément le dernier prix", () => {
  const c = prixComparables(FERMA125, FERMA15, AUJ);
  assert.equal(c.n.prix, 13.49);
  assert.equal(c.ecartRabais, 9);
  const osb = prixComparables(OSB15, OSB25, AUJ);
  assert.equal(osb.ecartRabais, 13);
});

test("calcul : voisin − son matériel + le nouveau, dans la même gamme", () => {
  const biblio = [poste("140", LAINE(140), "m2", 32), poste("200", LAINE(200), "m2", 36.95)];
  const r = proposerPrix({ poste: { designation: LAINE(60), unit: "m2" }, bibliotheque: biblio, articles: [PBM60, PBM140, PBM200, UNIROLL200], aujourdhui: AUJ });
  assert.ok(r.propose);
  // Le voisin 140 mm d'abord (plus proche en mots, à égalité : le premier) ; 200 mm a un matériel à 98 % de son prix.
  assert.equal(r.voisin.poste.id, "140");
  assert.equal(r.prix, arrondi5(32 - 25.63 + 11.35));
  assert.equal(r.confiance, "à vérifier");
  assert.deepEqual(r.lignes.map((l) => l.montant), [32, -25.63, 11.35]);
  assert.ok(r.remarques.some((x) => /80 % du prix posé de votre poste voisin/.test(x)));
});

test("calcul : le voisin dont le matériel ambigu se tranche par la gamme du nouveau matériel", () => {
  // Poste 140 sans prix, seul voisin 200 mm : PBM 030 200 (même gamme que PBM 030 140) est retenu, pas Uniroll ;
  // puis le garde-fou refuse : le matériel ferait 98 % du prix posé du voisin.
  const r = proposerPrix({ poste: { designation: LAINE(140), unit: "m2" }, bibliotheque: [poste("200", LAINE(200), "m2", 36.95)], articles: [PBM140, PBM200, UNIROLL200], aujourdhui: AUJ });
  assert.ok(!r.propose);
  assert.match(r.raison, /98 % de son prix posé/);
  assert.equal(r.materiel?.article.cle, "pbm140");
});

test("calcul : une cloison, deux plaques par m², prix au même niveau de rabais", () => {
  const r = proposerPrix({ poste: { designation: CLOISON("15"), unit: "m2" }, bibliotheque: [poste("c125", CLOISON("12.5"), "m2", 94.05)], articles: [FERMA125, FERMA15], aujourdhui: AUJ });
  assert.ok(r.propose);
  assert.equal(r.prix, arrondi5(94.05 - 2 * 11.8 + 2 * 13.49));
  assert.equal(r.confiance, "à vérifier");
  assert.ok(r.remarques.some((x) => /Pas le même produit/.test(x)));
  // Payé à 13.49 et 20.75 : deux résultats, et la raison le dit une fois.
  assert.ok(r.propose && r.avecDernier && r.remarques.some((x) => /Deux prix sont proposés/.test(x)));
});

test("garde-fous : rabais trop différents, gammes différentes et prix trop éloignés, fournisseurs, ancienneté", () => {
  const biblio = [poste("o15", "Panneaux OSB/3 épaisseur 15 mm, posés cloués/vissés sur ossature", "m2", 32.2)];
  const osb = proposerPrix({ poste: { designation: "Panneaux OSB/3 épaisseur 25 mm, posés cloués/vissés sur ossature", unit: "m2" }, bibliotheque: biblio, articles: [OSB15, OSB25], aujourdhui: AUJ });
  assert.ok(!osb.propose && /même rabais \(-65 % et -78 %\)/.test(osb.raison));

  const epsBiblio = [poste("e160", "Isolation thermique de toiture plate en panneaux EPS (qualité de base type EPS 20) ép. 160 mm, 1 couche, pose libre", "m2", 37.55)];
  const eps = proposerPrix({ poste: { designation: "Isolation thermique de toiture plate en panneaux EPS (qualité de base type EPS 20) ép. 60 mm, 1 couche, pose libre", unit: "m2" }, bibliotheque: epsBiblio, articles: [EPS_FACADE, EPS_PERIM], aujourdhui: AUJ });
  assert.ok(!eps.propose && /pas les mêmes produits/.test(eps.raison));
  // Le matériel trouvé reste montré (il ne remplit pas la case).
  assert.equal(eps.materiel?.article.cle, "eps60");

  const v = { poste: biblio[0], score: 1, change: "" };
  const m = (a: ArticleAchat) => ({ article: a, famille: "osb", prix_par_unite: a.dernier_prix, facteur: 1, conversion: null });
  const autre = garder({ voisin: v, ancien: m(OSB15), nouveau: m({ ...OSB25, fournisseur: "Debrunner Acifer AG", lignes: [{ prix: 12.17, rabais_pct: -65, le: "2026-07-27" }] }), aujourdhui: AUJ });
  assert.ok(!autre.ok && /même fournisseur/.test(autre.raison));
  const vieux = garder({ voisin: v, ancien: m({ ...OSB15, dernier_le: "2025-06-01" }), nouveau: m(OSB25), aujourdhui: AUJ });
  assert.ok(!vieux.ok && /plus d'un an/.test(vieux.raison));
  const offre = garder({ voisin: v, ancien: m(OSB15), nouveau: m({ ...OSB25, sorte: "propose" }), aujourdhui: AUJ });
  assert.ok(!offre.ok && /payé et un prix proposé/.test(offre.raison));
});

test("rien n'est proposé sans voisin, sans matériel, ou pour un ouvrage sans matériel", () => {
  const a = [PBM60, PBM140];
  assert.match((proposerPrix({ poste: { designation: LAINE(60), unit: "m2" }, bibliotheque: [], articles: a, aujourdhui: AUJ }) as { raison: string }).raison, /Aucun poste voisin/);
  const sansMat = proposerPrix({ poste: { designation: LAINE(100), unit: "m2" }, bibliotheque: [poste("140", LAINE(140), "m2", 32)], articles: a, aujourdhui: AUJ });
  assert.ok(!sansMat.propose && /Matériel du poste/.test(sansMat.raison));
  const regie = proposerPrix({ poste: { designation: "Régie charpentier: chef d'équipe", unit: "h" }, bibliotheque: [poste("r", "Régie charpentier: aide / manoeuvre", "h", 93)], articles: a, aujourdhui: AUJ });
  assert.ok(!regie.propose && /ne nomme pas de matériel/.test(regie.raison));
});

test("arrondi aux 5 centimes", () => {
  assert.equal(arrondi5(17.72), 17.7);
  assert.equal(arrondi5(97.425), 97.45);
  assert.equal(arrondi5(42.6), 42.6);
});

// ——— Écrans (lot « poste-materiel ») ———

// Les prix exacts lus sur les factures locales (27.11.2026), pour retrouver les nombres de l'écran.
const FERMA125_REEL = { ...FERMA125, dernier_prix: 11.803, prix_min: 11.803, prix_max: 11.803, lignes: [{ prix: 11.803, rabais_pct: -26, le: "2026-08-19" }] };
const FERMA15_REEL = {
  ...FERMA15,
  prix_min: 13.4875,
  lignes: [
    { prix: 20.75, rabais_pct: null, le: "2026-10-14" },
    { prix: 13.4875, rabais_pct: -35, le: "2026-07-29" },
  ],
};

test("sans matériel : régie, heures, dépose, désignation vide ; un ouvrage qui nomme un matériel n'en est pas", () => {
  assert.equal(sansMateriel("Travaux en régie, ouvrier qualifié", "h"), true);
  assert.equal(sansMateriel("Chef d'équipe", "h"), true);
  assert.equal(sansMateriel("Dépose de l'ancien carrelage", "m2"), true);
  assert.equal(sansMateriel("Heures de régie charpentier", "pce"), true);
  assert.equal(sansMateriel("  ", "m2"), true);
  assert.equal(sansMateriel(LAINE(60), "m2"), false);
  // Un ouvrage sans famille reconnue n'est pas « sans matériel » : l'écran propose de le chercher.
  assert.equal(sansMateriel("Fenêtre de toit 78x118 cm, y compris raccord", "pce"), false);
});

test("quantité lue : « 1 plaque par face » d'une cloison fait 2, « 2 x 2 plaques » 4, les couches ; rien d'écrit : rien", () => {
  assert.deepEqual(quantiteLue(CLOISON("15")), { texte: "1 plaque par face", nombre: 2 });
  assert.deepEqual(quantiteLue("Cloison légère type 125 mm, 2 x 2 plaques standard 12.5 mm par face, laine minérale 75 mm"), { texte: "2 x 2 plaques par face", nombre: 4 });
  assert.deepEqual(quantiteLue("Isolation laine minérale 2 couches 2x120 mm (240 mm)"), { texte: "2 couches", nombre: 2 });
  assert.equal(quantiteLue(LAINE(140)), null);
  assert.equal(quantiteLue("Panneaux OSB/3 épaisseur 15 mm"), null);
});

test("recherche du matériel : préremplie par la famille et la cote ; la famille compte comme un mot ; un nombre entier", () => {
  assert.equal(rechercheDuPoste("Isolation en laine minérale 200 mm posée en nappe sur plafond suspendu"), "laine 200");
  assert.equal(rechercheDuPoste(CLOISON("12.5")), "fibres-gypse 12.5");
  assert.equal(rechercheDuPoste("Panneaux 3 plis épicéa 27 mm, posés vissés"), "3 plis 27");
  assert.equal(rechercheDuPoste("Travaux en régie"), "");
  const tous = [PBM60, PBM140, PBM200, UNIROLL200, OSB15, OSB25, FERMA125, FERMA15, LATTE, TUILE];
  // « laine minérale 200 mm » : la famille trouve PBM 030 ép. 200 mm et Uniroll 200 mm, qui ne disent pas « laine ».
  assert.deepEqual(chercherArticles("laine 200", tous).map((a) => a.cle), ["pbm200", "uni200"]);
  assert.deepEqual(chercherArticles("laine minérale 200", tous).map((a) => a.cle), ["pbm200", "uni200"]);
  // « 15 » trouve « 15MM », jamais « 1500X1000MM » ; « 12,5 » et « 12.5 » se valent.
  assert.deepEqual(chercherArticles("fermacell 15", tous).map((a) => a.cle), ["f15"]);
  assert.deepEqual(chercherArticles("fermacell 12,5", tous).map((a) => a.cle), ["f125"]);
  assert.deepEqual(chercherArticles("egger 25", tous).map((a) => a.cle), ["osb25"]);
  assert.deepEqual(chercherArticles("", tous), []);
  // Les articles retenus par les règles strictes d'abord (mêmes cotes), puis le reste ; sans texte : eux seuls.
  const r = articlesPourLePoste({ designation: LAINE(60), unit: "m2" }, tous, "laine");
  assert.equal(r.articles[0].cle, "pbm60");
  assert.deepEqual([...r.pourLePoste], ["pbm60"]);
  assert.deepEqual(articlesPourLePoste({ designation: LAINE(60), unit: "m2" }, tous, "").articles.map((a) => a.cle), ["pbm60"]);
  // Jamais un prix proposé.
  assert.deepEqual(articlesPourLePoste({ designation: LAINE(60), unit: "m2" }, [{ ...PBM60, sorte: "propose" }], "laine").articles, []);
});

test("bornes : payé à des prix qui varient de plus de 15 %, les deux bornes ; sinon un seul prix", () => {
  assert.deepEqual(bornesDuPrix(FERMA15_REEL), [13.4875, 20.75]);
  assert.equal(bornesDuPrix(PBM60), null);
  assert.equal(bornesDuPrix({ prix_min: 10, prix_max: 11.5 }), null);
});

test("calcul avec les liens : le matériel du voisin vient du lien (quantité 2), 97.40 à vérifier ; refus des rabais trop différents", () => {
  const voisin = { poste: poste("c125", CLOISON("12.5"), "m2", 94.05), score: 1, change: "" };
  const r = calculer({ poste: { designation: CLOISON("15"), unit: "m2" }, voisin, ancien: materielDuLien(FERMA125_REEL, 2), nouveau: materielDuLien(FERMA15_REEL, 2), aujourdhui: "2026-11-27" });
  assert.ok(r.propose);
  // 94.05 − 2 × 11.803 + 2 × 13.4875 = 97.419, arrondi à 97.40 (l'écran dit « 97.42, arrondi aux 5 centimes »).
  assert.equal(r.prix, 97.4);
  assert.equal(Number(r.brut.toFixed(2)), 97.42);
  assert.equal(r.confiance, "à vérifier");
  assert.equal(r.prixN.prix, 13.4875, "le prix payé au même niveau de rabais, pas le dernier");
  assert.match(r.remarques[0], /pas été payés au même rabais \(-26 % et -35 %\)/);
  // Les dates des remarques sont dites comme à l'écran, jamais en AAAA-MM-JJ.
  // Deux résultats (décision du 27.11.2026) : 97.40 au même rabais, 111.95 avec le dernier prix payé (94.05 − 2 × 11.803 + 2 × 20.75).
  assert.equal(r.avecDernier?.prix, 111.95);
  assert.equal(r.avecDernier?.prixN.prix, 20.75);
  assert.ok(r.remarques.some((x) => /avec 13.49 \(au rabais le plus proche de celui du matériel du voisin\), ou avec le dernier prix payé, 20.75/.test(x)));
  assert.ok(r.remarques.every((x) => !/\d{4}-\d{2}-\d{2}/.test(x)));

  const osb = calculer({
    poste: { designation: "Panneaux OSB/3 épaisseur 25 mm, posés cloués/vissés sur ossature", unit: "m2" },
    voisin: { poste: poste("o15", "Panneaux OSB/3 épaisseur 15 mm, posés cloués/vissés sur ossature", "m2", 32.2), score: 1, change: "" },
    ancien: materielDuLien(OSB15, 1),
    nouveau: materielDuLien(OSB25, 1),
    aujourdhui: AUJ,
  });
  assert.ok(!osb.propose && /-65 % et -78 %/.test(osb.raison));
  // Laine 60 depuis le voisin 140 relié : 32.00 − 25.63 + 11.35 = 17.72, arrondi à 17.70, à vérifier (80 % du prix posé).
  const laine = calculer({ poste: { designation: LAINE(60), unit: "m2" }, voisin: { poste: poste("140", LAINE(140), "m2", 32), score: 1, change: "" }, ancien: materielDuLien(PBM140, 1), nouveau: materielDuLien(PBM60, 1), aujourdhui: AUJ });
  assert.ok(laine.propose && laine.prix === 17.7 && laine.confiance === "à vérifier");
});

// ——— Corrections après relecture (A1 à A5, C9) ———

const V140 = { poste: poste("140", LAINE(140), "m2", 32), score: 1, change: "" };
const LATTE_M = article({ cle: "latte-m", designation: "Latte brute sèche à l'air sapin/épicéa", complement: "CH 27x60 mm", unite: "ML", dernier_prix: 0.935, lignes: [{ prix: 0.935, rabais_pct: -30, le: "2026-08-19" }] });
const LATTE_M2 = article({ cle: "latte-m-2", designation: "Latte brute sèche à l'air sapin/épicéa", complement: "CH 24x48 mm", unite: "ML", dernier_prix: 0.85, lignes: [{ prix: 0.85, rabais_pct: -30, le: "2026-08-19" }] });
const LATTAGE = (s: string) => `Lattage sapin ${s} mm pour tuiles, entraxe selon tuile, y compris fixations`;

test("A1 : une quantité d'une unité à l'autre (des mètres de latte par m²) n'est jamais « Proche », et la raison le dit", () => {
  // Les deux lattages au m², les deux lattes au mètre : les mêmes garde-fous, mais la quantité est une estimation.
  const voisin = { poste: poste("l2448", LATTAGE("24x48"), "m2", 18), score: 1, change: "" };
  const r = calculer({ poste: { designation: LATTAGE("27x60"), unit: "m2" }, voisin, ancien: materielDuLien(LATTE_M2, 2.9), nouveau: materielDuLien(LATTE_M, 2.9), aujourdhui: AUJ });
  assert.ok(r.propose);
  assert.equal(r.confiance, "à vérifier");
  assert.match(r.remarques[0], /payé au mètre, le poste se compte au m² : la quantité \(2\.9 mètres par m²\) est une estimation/);
  // m², m2, M2, qm : la même unité ; ML et m aussi ; rien n'est « différent » pour une simple écriture.
  assert.ok(unitesEgales("m²", "M2") && unitesEgales("qm", "m2") && unitesEgales("ML", "m") && !unitesEgales("ML", "m2") && !unitesEgales("RL", "m2"));
  const laine = calculer({ poste: { designation: LAINE(60), unit: "m²" }, voisin: V140, ancien: materielDuLien(PBM140, 1), nouveau: materielDuLien(PBM60, 1), aujourdhui: AUJ });
  assert.ok(laine.propose && laine.remarques.every((x) => !/estimation/.test(x)));
  // Les mots : « mètres » au pluriel, « pièces », « à la tonne ».
  assert.equal(uniteDite("ML", true), "mètres");
  assert.equal(uniteDite("PCE", true), "pièces");
  assert.equal(uniteDite("pce"), "pièce");
  assert.equal(uniteAu("t"), "à la tonne");
  assert.equal(uniteAu("RL"), "par rl");
});

test("A2 : « même rabais » seulement si c'est vrai ; au-delà d'un point, à vérifier ; un rabais non imprimé n'est jamais le même", () => {
  const avec = (x: ArticleAchat, rabais: number | null) => ({ ...x, lignes: [{ prix: x.dernier_prix, rabais_pct: rabais, le: x.dernier_le }] });
  const calc = (r140: number | null, r60: number | null) =>
    calculer({ poste: { designation: LAINE(60), unit: "m2" }, voisin: { ...V140, poste: poste("140", LAINE(140), "m2", 60) }, ancien: materielDuLien(avec({ ...PBM140, achats: 3 }, r140), 1), nouveau: materielDuLien(avec({ ...PBM60, achats: 3 }, r60), 1), aujourdhui: AUJ });
  // Même rabais, rien d'autre à redire : « Proche ».
  const meme = calc(-52, -52);
  assert.ok(meme.propose && meme.confiance === "proche", JSON.stringify(meme));
  // Un demi-point : encore proche, jamais dit « le même ».
  const demi = calc(-52, -52.5);
  assert.ok(demi.propose && demi.confiance === "proche");
  // Deux points : à vérifier, avec la raison.
  const deux = calc(-52, -50);
  assert.ok(deux.propose && deux.confiance === "à vérifier" && /pas été payés au même rabais \(-52 % et -50 %\)/.test(deux.remarques[0]));
  // Un rabais non imprimé d'un côté : à vérifier, jamais « le même ».
  const inconnu = calc(-52, null);
  assert.ok(inconnu.propose && inconnu.confiance === "à vérifier" && /n'est pas imprimé/.test(inconnu.remarques[0]));
  assert.equal(prixComparables(avec(PBM140, -52), avec(PBM60, null), AUJ).ecartRabais, null);
  // Une paire aux deux rabais connus passe avant une paire au rabais inconnu.
  const deuxLignes = { ...PBM60, lignes: [{ prix: 12, rabais_pct: null, le: "2026-09-01" }, { prix: 11.35, rabais_pct: -52, le: "2026-08-19" }] };
  assert.equal(prixComparables(avec(PBM140, -52), deuxLignes, AUJ).n.prix, 11.35);
});

test("A4 : le même article à la même quantité : le prix posé du voisin tel quel ; à une autre quantité : le calcul ordinaire", () => {
  const voisin = { poste: poste("c125", CLOISON("12.5"), "m2", 94.05), score: 1, change: "" };
  const r = calculer({ poste: { designation: CLOISON("15"), unit: "m2" }, voisin, ancien: materielDuLien(FERMA15_REEL, 2), nouveau: materielDuLien(FERMA15_REEL, 2), aujourdhui: AUJ });
  assert.ok(r.propose && r.memeMateriel && r.prix === 94.05);
  // Jamais mieux que ce que disent les autres garde-fous : payé à deux prix très différents, à vérifier.
  assert.equal(r.confiance, "à vérifier");
  const autreQuantite = calculer({ poste: { designation: CLOISON("15"), unit: "m2" }, voisin, ancien: materielDuLien(FERMA125_REEL, 2), nouveau: materielDuLien(FERMA125_REEL, 4), aujourdhui: AUJ });
  assert.ok(autreQuantite.propose && !autreQuantite.memeMateriel);
  assert.equal(Number(autreQuantite.brut.toFixed(3)), Number((94.05 + 2 * 11.803).toFixed(3)));
});

test("A5 : quand c'est la quantité qui cloche (2 plaques contre 1), le refus dit la quantité, pas « pas le même produit »", () => {
  const voisin = { poste: poste("c125", CLOISON("12.5"), "m2", 94.05), score: 1, change: "" };
  const memeRabais = { ...FERMA15_REEL, cle: "f15b", lignes: [{ prix: 13.4875, rabais_pct: -26, le: "2026-07-29" }], prix_min: 13.4875, prix_max: 13.4875, dernier_prix: 13.4875, dernier_le: "2026-07-29" };
  const r = calculer({ poste: { designation: CLOISON("15"), unit: "m2" }, voisin, ancien: materielDuLien(FERMA125_REEL, 4), nouveau: materielDuLien(memeRabais, 1), aujourdhui: AUJ });
  assert.ok(!r.propose);
  assert.match(r.raison, /Votre poste voisin compte 4 m² par m², ce poste 1 m² par m² : vérifiez la quantité de ce poste/);
});

test("C9 : une ligne payée sans date ne sert ni de dernier prix ni dans un calcul", () => {
  const sansDate = { ...PBM60, lignes: [{ prix: 9, rabais_pct: -52, le: null }, { prix: 11.35, rabais_pct: -52, le: "2026-08-19" }] };
  assert.equal(prixComparables(PBM140, sansDate, AUJ).n.prix, 11.35);
});

test("voisin choisi par le patron : sa ressemblance compte (moins de 85 % : à vérifier)", () => {
  const v = voisinChoisi({ designation: LAINE(60) }, poste("osb", "Panneaux OSB/3 épaisseur 15 mm, posés", "m2", 32.2));
  assert.ok(v.score < 0.85);
  assert.match(v.change, /épaisseur 15 → 60 mm/);
  const m = materielDuLien(PBM60, 1.5);
  assert.equal(m.facteur, 1.5);
  assert.equal(Number(m.prix_par_unite.toFixed(3)), 17.025);
  assert.equal(m.famille, "laine");
});
