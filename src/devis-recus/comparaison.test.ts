import assert from "node:assert/strict";
import { test } from "node:test";
import { preparerBrouillon } from "./brouillon";
import { resumeAReposer, resumeDe, resumeLu } from "./resume";
import { comparer, memesUnites, pctEntier, sansInterne, sensDe, uniteDeLeurLigne, verdictDe, type CoutMateriel, type PosteDuPatron, type Rapprochement, type Saisie } from "./comparaison";
import { motsDuPatron, prixPosePropose, relireGeste, relireSaisie } from "./gestes";
import { fabriquerDevis, type ChapitreImprime, type DevisLu, type DocumentImprime, type LigneImprimeeDevis } from "./lecture-devis";
import { compositionsParChapitre, positionsPourLeRapprochement, postesDuDevis, rapprochementsDeLIA, rapprochementsIdentiques, reunir } from "./rapprochement";

// Des devis et des postes inventés (aucun nom ni prix des devis remis par le patron).

const DOC: DocumentImprime = {
  type_document: "devis", raison_autre: "aucune", entreprise: "Concurrent Essai SA", localite: "", numero: "", date: "", nature: [], commune: "", monnaie: "CHF",
  total_lignes: "", rabais: [], arrondi: "", total_ht: "", escompte_pct: "", tva_pct: "", tva_montant: "", total_ttc: "",
};
const L = (l: Partial<LigneImprimeeDevis>): LigneImprimeeDevis => ({
  numero: "", designation: "Travail", complement: "", cotes: "", quantite: "", unite: "", prix_unitaire: "", montant: "", sorte: "poste", hors_total: false, ...l,
});
const C = (c: Partial<ChapitreImprime>): ChapitreImprime => ({ numero: "", titre: "", montant: "", pour_information: false, travaux: [], lignes: [], ...c });
function devis(chapitres: ChapitreImprime[], doc: Partial<DocumentImprime> = {}): DevisLu {
  const r = fabriquerDevis({ document: { ...DOC, ...doc }, chapitres, informations: [], lignes_illisibles: [] });
  assert.ok("devis" in r);
  return r.devis;
}
const P = (id: string, designation: string, unite: string | null, prix: number, article: string | null = id): PosteDuPatron => ({ id, designation, unite, prix, article });
const sur = (poste: PosteDuPatron, confiance: Rapprochement["confiance"] = "haute"): Rapprochement => ({ origine: "bibliotheque", confiance, poste });
const prix = (p: number, designation: string, prixPoses = true): Saisie => ({ sorte: "prix", prix: p, designation, prixPoses });

// Leur devis : 6 lignes et une option ; 10 000 au total.
const LEUR = devis([
  C({
    titre: "Peinture",
    lignes: [
      L({ designation: "Peinture murs dispersion", quantite: "100", unite: "m2", prix_unitaire: "20.00", montant: "2'000.00" }),
      L({ designation: "Peinture plafonds", quantite: "50", unite: "m2", prix_unitaire: "24.00", montant: "1'200.00" }),
      L({ designation: "Protection des sols", quantite: "1", unite: "gl", prix_unitaire: "800.00", montant: "800.00" }),
      L({ designation: "Lasure boiseries", quantite: "40", unite: "m", prix_unitaire: "25.00", montant: "1'000.00" }),
      L({ designation: "Crépi façade", quantite: "100", unite: "m2", prix_unitaire: "45.00", montant: "4'500.00" }),
      L({ designation: "Nettoyage", quantite: "5", unite: "h", prix_unitaire: "100.00", montant: "500.00" }),
    ],
  }),
  C({ titre: "Options", lignes: [L({ designation: "Seconde couche façade", sorte: "option", quantite: "100", unite: "m2", prix_unitaire: "10.00", montant: "1'000.00" })] }),
], { total_ht: "10'000.00" });

const MURS = P("a1", "Peinture murale 2 couches", "m²", 22);
const PLAFONDS = P("a2", "Peinture de plafond", "m2", 26);
const LASURE = P("a3", "Lasure sur bois", "ml", 30);
const CREPI = P("a4", "Crépi ribé 2 mm", "m2", 40);
const PROTECTION = P("a5", "Protection sols", "pce", 300);
const OPTION = P("a6", "Couche supplémentaire", "m2", 11);
const CONNUS = new Map([MURS, PLAFONDS, LASURE, CREPI, PROTECTION, OPTION, P("a7", "Protection des sols et meubles", "fft", 650)].map((p) => [p.id, p]));

test("chaque ligne a un état ; aucune n'est cachée ; le signal des lignes sans prix vient en tête", () => {
  const rapprochements = new Map<number, Rapprochement>([
    [0, sur(MURS, "identique")],
    [1, sur(PLAFONDS)],
    [2, sur(PROTECTION)], // unité différente : à la main
    [3, sur(LASURE, "moyenne")], // peu sûr : sans prix, proposé
    [4, sur(CREPI)],
    // 5 : rien
    [6, sur(OPTION)],
  ]);
  const c = comparer({ devis: LEUR, rapprochements });
  assert.equal(c.lignes.length, 7);
  assert.deepEqual(c.lignes.map((l) => l.etat), ["comparee", "comparee", "a_la_main", "sans_prix", "comparee", "sans_prix", "comparee"]);
  assert.match(c.lignes[2].raison!, /Unité différente : gl chez eux, pce chez vous/);
  assert.match(c.lignes[3].raison!, /« Lasure sur bois » est proposé, à confirmer/);
  assert.match(c.lignes[5].raison!, /aucun poste proche/);
  assert.deepEqual(c.lignes[0].ecart, { prixFr: 2, pct: 10, montantFr: 200 });
  assert.equal(c.lignes[0].sens, "meme_niveau");
  assert.equal(c.lignes[4].sens, "moins_cher");
  assert.deepEqual(c.comparees, { lignes: 3, leur: 7700, vous: 7500, part: 0.77 });
  assert.deepEqual(c.sansPrix, { lignes: 2, horsTotal: 0, leur: 1500, part: 0.15 });
  assert.deepEqual(c.aLaMain, { lignes: 1, leur: 800, part: 0.08 });
  assert.equal(c.signaux[0], "2 lignes sans prix chez vous, CHF 1'500.00 du devis reçu (15 %) : donnez votre prix pour les comparer.");
  assert.match(c.signaux[1], /1 ligne à comparer à la main/);
  assert.deepEqual(c.aPart, { lignes: 1, leur: 1000, vous: 1100 });
  assert.ok(c.verdict.net);
  assert.equal(c.verdict.sens, "meme_niveau");
  assert.equal(
    c.verdict.phrase,
    "Vos prix sont au même niveau que les leurs (−3 %, − CHF 200.00 sur CHF 7'700.00), sur 3 lignes sur 6, soit 77 % du montant du devis reçu. Une partie seulement se compare : à confirmer en complétant vos prix.",
  );
});

test("défaut 1 : un rabais sur sa propre ligne ; le patron à 95 contre 100 moins 10 % est plus cher, pas moins cher", () => {
  const d = devis([C({ lignes: [
    L({ designation: "Crépi", quantite: "100", unite: "m2", prix_unitaire: "100.00", montant: "10'000.00" }),
    L({ designation: "Rabais", sorte: "deduction", montant: "-1'000.00" }),
  ] })], { total_ht: "9'000.00" });
  const c = comparer({ devis: d, rapprochements: new Map([[0, sur(P("c1", "Crépi", "m2", 95))]]) });
  assert.equal(c.lignes[0].leur.prixNet, 90);
  assert.equal(c.lignes[0].ecart?.pct, 6);
  assert.equal(c.total.leur, 9000);
  assert.ok(c.verdict.net && c.verdict.pct === 6 && c.verdict.ecartFr === 500);
  assert.match(c.lignes[1].raison!, /déduction de l'autre entreprise \(CHF 1'000.00\) : elle est répartie sur leurs prix/);
});

test("défaut 3 : leurs lignes TVA comprise sont ramenées hors TVA, et c'est dit en tête ; un facteur inconnu : pas de verdict net", () => {
  const d = devis([C({ lignes: [L({ designation: "Peinture", quantite: "100", unite: "m2", prix_unitaire: "100.00", montant: "10'000.00" })] })], {
    total_ttc: "10'000.00", tva_pct: "8.1", tva_montant: "749.31",
  });
  const c = comparer({ devis: d, rapprochements: new Map([[0, sur(P("p1", "Peinture", "m2", 95))]]) });
  assert.equal(c.lignes[0].leur.prixNet, 92.5069);
  assert.ok(c.verdict.net && c.verdict.pct === 3);
  assert.match(c.signaux.join(" "), /TVA comprise : leurs prix sont ramenés hors TVA/);
  const faux = devis([C({ titre: "Murs", montant: "900.00", lignes: [L({ designation: "Peinture", quantite: "10", unite: "m2", prix_unitaire: "100.00", montant: "1'000.00" })] })]);
  const cf = comparer({ devis: faux, rapprochements: new Map([[0, sur(P("p1", "Peinture", "m2", 95))]]) });
  assert.equal(cf.verdict.net, false, "un facteur inconnu ne penche pas vers « moins cher »");
  assert.match(cf.verdict.phrase, /Pas de verdict : les totaux du devis reçu ne tombent pas juste/);
  assert.match(cf.signaux.join(" "), /Pas de verdict net : regardez les contrôles des totaux/);
});

test("défaut 4 : une ligne en alerte sort du verdict tant qu'il ne l'a pas confirmée ; dispersion dite ; arrondis justes", () => {
  const d = devis([C({ lignes: [
    L({ designation: "Grand ouvrage", quantite: "1", unite: "pce", prix_unitaire: "9'500.00", montant: "9'500.00" }),
    L({ designation: "Petit ouvrage", quantite: "1", unite: "pce", prix_unitaire: "500.00", montant: "500.00" }),
  ] })]);
  const r = new Map([[0, sur(P("g", "Grand", "pce", 23750))], [1, sur(P("p", "Petit", "pce", 500))]]);
  const c = comparer({ devis: d, rapprochements: r });
  assert.equal(c.lignes[0].horsVerdict, true);
  assert.equal(c.verdict.net, false, "la ligne en alerte ne décide pas du verdict");
  assert.match(c.signaux.join(" "), /1 ligne à l'écart très grand \(CHF 9'500.00 du devis reçu\) : hors du verdict/);
  const confirme = comparer({ devis: d, rapprochements: r, confirmees: new Set([0]) });
  assert.ok(confirme.verdict.net && confirme.verdict.sens === "beaucoup_plus_cher");
  // +40 %, −40 %, −5 % : au même niveau en tout, mais dit, et prudent.
  const d3 = devis([C({ lignes: [
    L({ designation: "A", quantite: "1", unite: "pce", prix_unitaire: "1'000.00", montant: "1'000.00" }),
    L({ designation: "B", quantite: "1", unite: "pce", prix_unitaire: "1'000.00", montant: "1'000.00" }),
    L({ designation: "C", quantite: "1", unite: "pce", prix_unitaire: "1'000.00", montant: "1'000.00" }),
  ] })]);
  const c3 = comparer({ devis: d3, rapprochements: new Map([[0, sur(P("a", "A", "pce", 1400))], [1, sur(P("b", "B", "pce", 600))], [2, sur(P("c", "C", "pce", 1000))]]) });
  assert.ok(c3.verdict.net && c3.verdict.prudence);
  assert.equal(
    c3.verdict.phrase,
    "Vos prix sont au même niveau que les leurs (0 %, CHF 0.00 sur CHF 3'000.00), sur 3 lignes sur 3, soit 100 % du montant du devis reçu. Attention : 2 lignes à plus de 25 % d'écart, dans les deux sens : le total cache des écarts qui se compensent.",
  );
  // Un seul arrondi décide du mot : 10.4 % est « 10 % », au même niveau.
  assert.equal(pctEntier(0.104), 10);
  assert.equal(sensDe(pctEntier(0.104)), "meme_niveau");
  assert.equal(pctEntier(-0.004), 0);
  assert.equal(verdictDe({ sc: { lignes: 10, leur: 1000, vous: 1104 }, partComparee: 1, totalLignes: 10, nbSansPrix: 0 }).phrase.startsWith("Vos prix sont au même niveau que les leurs (+10 %"), true);
});

test("seuils et unités : 10 et 25 % ; « pce. » = « pce » ; une pièce à cotes sans unité imprimée est une pièce, et c'est dit", () => {
  assert.equal(sensDe(11), "plus_cher");
  assert.equal(sensDe(25), "plus_cher");
  assert.equal(sensDe(26), "beaucoup_plus_cher");
  assert.equal(sensDe(-30), "beaucoup_moins_cher");
  assert.ok(memesUnites("pce.", "pce"));
  assert.ok(memesUnites("m²", "M2"));
  assert.ok(!memesUnites("m", "m2"));
  const d = devis([C({ lignes: [L({ designation: "Store", cotes: "2'000 x 1'000mm", prix_unitaire: "3 x 900.00", montant: "2'700.00" })] })]);
  const c = comparer({ devis: d, rapprochements: new Map([[0, sur(P("s", "Store à lamelles", "pce.", 950))]]) });
  assert.equal(c.lignes[0].etat, "comparee");
  assert.match(c.lignes[0].raison!, /Unité non imprimée sur le devis reçu : une pièce est supposée/);
  const m2 = comparer({ devis: d, rapprochements: new Map([[0, sur(P("s", "Store à lamelles", "m2", 380))]]) });
  assert.match(m2.lignes[0].raison!, /Leur prix au m² d'une pièce \(2 m²\) : CHF 450.00, une indication seulement/);
});

test("défaut 5 : un chapitre illisible ou sans prix chez eux reste un élément et se compte en tête", () => {
  const d = devis([
    C({ numero: "1", titre: "Charpente", montant: "1 000.00" }),
    C({ numero: "2", titre: "Ferblanterie", montant: "sur demande" }),
    C({ numero: "3", titre: "Fermeture", montant: "0.00" }),
  ], { total_ht: "1 000.00" });
  const c = comparer({ devis: d, saisies: new Map([[0, prix(1050, "Ma charpente complète")]]) });
  assert.deepEqual(c.lignes.map((l) => l.etat), ["comparee", "a_la_main", "a_la_main"]);
  assert.match(c.signaux.join(" "), /2 lignes du devis reçu sans prix lisible/);
});

test("chapitre au forfait : un seul poste ne suffit pas ; son total, ou une composition de ses postes, le compare", () => {
  const d = devis([
    C({ numero: "1", titre: "Charpente", montant: "20 000.00", travaux: [{ numero: "1 1", texte: "Charpente 2 pans" }] }),
    C({ numero: "2", titre: "Couverture", montant: "10 000.00" }),
    C({ numero: "3", titre: "Pour information (non additionné pergola)", montant: "(5 000.00)", pour_information: true }),
  ], { total_ht: "30 000.00" });
  const charpente = P("b1", "Charpente bois massif", "m2", 120);
  const c1 = comparer({ devis: d, rapprochements: new Map([[0, sur(charpente)]]) });
  assert.match(c1.lignes[0].raison!, /Chapitre au forfait/);
  const saisies = new Map<number, Saisie>([
    [0, { sorte: "postes", origine: "bibliotheque", postes: [{ poste: charpente, quantite: 150 }, { poste: P("b2", "Étude et plans", "fft", 1500), quantite: 1 }] }],
    [1, prix(9000, "Couverture tuiles, lattage")],
    [2, prix(6000, "Pergola alu")],
  ]);
  const c2 = comparer({ devis: d, saisies });
  assert.equal(c2.lignes[0].vous?.prix, 19500);
  assert.deepEqual(c2.comparees, { lignes: 2, leur: 30000, vous: 28500, part: 1 });
  assert.deepEqual(c2.aPart, { lignes: 1, leur: 5000, vous: 6000 });
});

test("prix d'achat : seulement payé, récent, même unité ; jamais dans le brouillon", () => {
  const couts = new Map<string, CoutMateriel>([
    ["a1", { prixParUnite: 7.5, unite: "m2", le: "2026-10-01", sorte: "paye" }],
    ["a4", { prixParUnite: 13.13, unite: "m2", le: "2025-01-01", sorte: "paye" }],
    ["a2", { prixParUnite: 6, unite: "m2", le: "2026-11-01", sorte: "propose" }],
  ]);
  const c = comparer({ devis: LEUR, rapprochements: new Map([[0, sur(MURS)], [1, sur(PLAFONDS)], [4, sur(CREPI)]]), coutsMateriel: couts, aujourdhui: "2026-12-11" });
  assert.deepEqual(c.lignes[0].interne, { coutParUnite: 7.5, resteAligneParUnite: 12.5, resteVotreParUnite: 14.5, resteAligne: 1250, resteVotre: 1450, le: "2026-10-01" });
  assert.equal(c.lignes[1].interne, undefined);
  assert.equal(c.lignes[4].interne, undefined);
  const b = JSON.stringify(preparerBrouillon(c.lignes.map(sansInterne), CONNUS));
  assert.ok(!b.includes("7.5") && !b.includes("13.13") && !b.includes("interne"));
});

test("défauts 6 et 8 : le brouillon ne reprend que les lignes comparées et sûres, relit ses postes, jamais un rabais ni leurs mots longs", () => {
  const d = devis([C({ lignes: [
    L({ designation: "Peinture murs dispersion", quantite: "100", unite: "m2", prix_unitaire: "20.00", montant: "2'000.00" }),
    L({ designation: "Fenêtre bois", quantite: "12", unite: "pce", prix_unitaire: "100.00", montant: "1'300.00" }), // en écart
    L({ designation: "Lasure des boiseries extérieures, deux couches", quantite: "40", unite: "m", prix_unitaire: "25.00", montant: "1'000.00" }),
    L({ designation: "Rabais", sorte: "deduction", montant: "-300.00" }),
    L({ designation: "Nettoyage", quantite: "5", unite: "pce.", prix_unitaire: "100.00", montant: "500.00" }),
    L({ designation: "Crépi façade", quantite: "10", unite: "m2", prix_unitaire: "45.00", montant: "450.00" }),
    L({ designation: "Grand ouvrage", quantite: "1", unite: "pce", prix_unitaire: "100.00", montant: "100.00" }), // en alerte
  ] })]);
  // L'écran a envoyé un prix et une désignation forgés : le serveur relit par l'identifiant.
  const forge = { ...MURS, prix: 1, designation: "Peinture murs dispersion" };
  const saisies = new Map<number, Saisie>([
    [0, (relireSaisie({ sorte: "poste", poste: forge }, d.lignes[0], CONNUS) as { saisie: Saisie }).saisie],
    [1, { sorte: "poste", origine: "bibliotheque", poste: P("a4", "Crépi ribé 2 mm", "m2", 40) }],
    [2, prix(32, "Lasure des boiseries extérieures, deux couches")], // leurs mots, plus de quatre : refusés au brouillon
    [4, { sorte: "poste", origine: "bibliotheque", poste: P("n1", "Nettoyage fin", "pce", 80) }],
    [5, { sorte: "poste", origine: "bibliotheque", poste: P("inconnu", "Crépi", "m2", 44) }], // effacé depuis le geste
    [6, { sorte: "poste", origine: "bibliotheque", poste: P("g1", "Grand ouvrage maison", "pce", 400) }],
  ]);
  const c = comparer({ devis: d, saisies });
  const connus = new Map([...CONNUS, ["n1", P("n1", "Nettoyage fin", "pce", 80)], ["g1", P("g1", "Grand ouvrage maison", "pce", 400)]]);
  const b = preparerBrouillon(c.lignes.map(sansInterne), connus);
  assert.deepEqual(b.positions.map((p) => [p.designation, p.quantity, p.unit, p.unit_price]), [
    ["Peinture murale 2 couches", 100, "m²", 22],
    ["Nettoyage fin", 5, "pce", 80],
  ]);
  assert.deepEqual(b.aCompleter.map((x) => x.rang), [1, 2, 3, 5, 6]);
  assert.match(b.aCompleter[0].raison, /Leur ligne ne tombe pas juste/, "une ligne en écart n'est jamais reprise, même avec un poste choisi");
  assert.match(b.aCompleter[1].raison, /sans vos mots/);
  assert.match(b.aCompleter[2].raison, /déduction de l'autre entreprise : pas reprise/);
  assert.match(b.aCompleter[3].raison, /a changé ou n'est plus dans vos prix/);
  assert.match(b.aCompleter[4].raison, /Écart très grand, pas confirmé/);
  const json = JSON.stringify(b.positions);
  for (const leur of ["Peinture murs dispersion", "Lasure des boiseries", "Concurrent", "\"unit_price\":20,", "\"unit_price\":1,"]) assert.ok(!json.includes(leur), leur);
  // Un chapitre au forfait rapproché d'un seul poste n'est pas un poste de quantité 1 dans le brouillon.
  const f = devis([C({ numero: "1", titre: "Charpente", montant: "20 000.00" })]);
  const cf = comparer({ devis: f, rapprochements: new Map([[0, sur(P("b1", "Charpente bois massif", "m2", 120))]]) });
  const bf = preparerBrouillon(cf.lignes.map(sansInterne), new Map([["b1", P("b1", "Charpente bois massif", "m2", 120)]]));
  assert.deepEqual(bf.positions, []);
  assert.match(bf.aCompleter[0].raison, /Chapitre au forfait/);
});

test("défauts 7, 8 et 9 : les gestes relus par le serveur ; ses mots ; le prix posé, son unité ; confirmer, défaire", () => {
  const ligne = { designation: "Lasure des boiseries extérieures, 2 couches", unite: "m", cotes: null, quantite: 40 };
  assert.deepEqual(relireSaisie({ sorte: "poste", poste: { id: "a1", prix: 1, designation: "x" } }, ligne, CONNUS), { saisie: { sorte: "poste", origine: "bibliotheque", poste: MURS } });
  assert.ok("refus" in relireSaisie({ sorte: "poste", poste: { id: "faux" } }, ligne, CONNUS));
  assert.ok("refus" in relireSaisie({ sorte: "postes", postes: [{ poste: { id: "a1" }, quantite: -1 }] }, ligne, CONNUS));
  assert.ok("refus" in relireSaisie({ sorte: "prix", prix: -5, designation: "Lasure maison" }, ligne, CONNUS));
  assert.ok("refus" in relireSaisie({ sorte: "inventé" }, ligne, CONNUS));
  assert.deepEqual(relireSaisie({ sorte: "prix", prix: 32, designation: "Lasure bois 2 passes" }, ligne, CONNUS), { saisie: { sorte: "prix", prix: 32, designation: "Lasure bois 2 passes", prixPoses: true } }, "coché d'office");
  // prixPoses strictement booléen ; un prix de 0 refusé pour un prix posé, permis pour la comparaison seule.
  assert.ok("refus" in relireGeste({ sorte: "prix", prix: 32, designation: "Lasure bois 2 passes", prixPoses: "oui" }, ligne, CONNUS));
  assert.ok("refus" in relireGeste({ sorte: "prix", prix: 0, designation: "Lasure bois 2 passes" }, ligne, CONNUS));
  assert.ok("geste" in relireGeste({ sorte: "prix", prix: 0, designation: "Lasure bois 2 passes", prixPoses: false }, ligne, CONNUS));
  for (const sorte of ["confirme", "deconfirmer", "effacer", "aucun"]) assert.deepEqual(relireGeste({ sorte }, ligne, CONNUS), { geste: { sorte } });
  // Ses mots : jusqu'à quatre mots, un texte égal est accepté ; au-delà, égal ou presque égal refusé.
  assert.deepEqual(motsDuPatron("Échafaudage", "Échafaudage"), { mots: "Échafaudage" });
  assert.deepEqual(motsDuPatron("Installation de chantier", "Installation de chantier"), { mots: "Installation de chantier" });
  assert.deepEqual(motsDuPatron("Lasure des boiseries extérieures, 2 couches", ligne.designation), { refus: "Écrivez ce travail avec vos mots : le texte de l'autre entreprise ne peut pas être repris." });
  assert.ok("refus" in motsDuPatron("lasure des boiseries exterieures 2 couches.", ligne.designation));
  assert.ok("refus" in motsDuPatron("Lasure chez M. Dupont", ligne.designation));
  assert.ok("refus" in motsDuPatron("  ", ligne.designation));
  // Le poste d'un de ses devis : repéré par sa place ; s'il a changé, le geste est refusé, et le brouillon le signale.
  const avant = P("devis:q1:0", "Charpente 2 pans", "m2", 100, null);
  const connus = new Map([[avant.id, { ...avant, prix: 120 }]]);
  assert.deepEqual(relireGeste({ sorte: "poste", poste: { id: avant.id, designation: avant.designation, prix: 100 } }, ligne, connus), { refus: "Votre devis a changé depuis : revoyez ce poste et choisissez-le à nouveau." });
  assert.ok("geste" in relireGeste({ sorte: "poste", poste: { id: avant.id, designation: avant.designation, prix: 120 } }, ligne, connus));
  // L'unité d'un prix posé : l'imprimée, ou la sienne ; jamais une unité supposée par le code.
  const stores = { designation: "Store à lamelles", unite: null, cotes: { largeur_mm: 2000, hauteur_mm: 1000, surface_m2: 2 }, quantite: 3 };
  assert.deepEqual(prixPosePropose({ sorte: "prix", prix: 950, designation: "Store électrique maison", prixPoses: true }, stores), { refus: "Choisissez l'unité de ce prix : elle n'est pas imprimée sur le devis reçu." });
  assert.deepEqual(prixPosePropose({ sorte: "prix", prix: 950, designation: "Store électrique maison", prixPoses: true, unite: "pce" }, stores), { prixPose: { cfc: null, designation: "Store électrique maison", unit: "pce", unit_price: 950, notes: null } });
  assert.ok("refus" in relireGeste({ sorte: "prix", prix: 950, designation: "Store électrique maison" }, stores, CONNUS), "coché d'office : l'unité est demandée");
  assert.ok("refus" in prixPosePropose({ sorte: "prix", prix: 950, designation: "x y z", prixPoses: false }, { designation: "Store", unite: "pce", cotes: null, quantite: 1 }));
});

test("défaut 7 : « pièce » n'est supposée que si rien ne contredit ; dite sur la ligne quel que soit son état", () => {
  assert.deepEqual(uniteDeLeurLigne({ unite: null, cotes: { largeur_mm: 10_000, hauteur_mm: 12_000, surface_m2: 120 }, quantite: 120 }), { unite: null, supposee: false });
  assert.deepEqual(uniteDeLeurLigne({ unite: null, cotes: { largeur_mm: 1200, hauteur_mm: 1300, surface_m2: 1.56 }, quantite: 3 }), { unite: "pce", supposee: true });
  assert.deepEqual(uniteDeLeurLigne({ unite: null, cotes: { largeur_mm: 1200, hauteur_mm: 1300, surface_m2: 1.56 }, quantite: 2.5 }), { unite: null, supposee: false });
  const d = devis([C({ lignes: [L({ designation: "Store", cotes: "1'200 x 1'300mm", prix_unitaire: "3 x 900.00", montant: "2'700.00" })] })]);
  const c = comparer({ devis: d });
  assert.equal(c.lignes[0].etat, "sans_prix");
  assert.match(c.lignes[0].raison!, /^Unité non imprimée sur le devis reçu : une pièce est supposée\. Vous n'avez pas de prix/);
  // Le drapeau « unité supposée », pour l'écran (il demande l'unité) : vrai ici, faux pour une unité imprimée ou absente.
  assert.equal(c.lignes[0].leur.unite, "pce");
  assert.equal(c.lignes[0].leur.uniteSupposee, true);
  const imprimee = comparer({ devis: devis([C({ lignes: [L({ designation: "Store", unite: "pce", quantite: "3", prix_unitaire: "900.00", montant: "2'700.00" })] })]) });
  assert.equal(imprimee.lignes[0].leur.uniteSupposee, false);
  const grande = comparer({ devis: devis([C({ lignes: [L({ designation: "Façade", cotes: "10'000 x 12'000mm", prix_unitaire: "120 x 90.00", montant: "10'800.00" })] })]) });
  assert.equal(grande.lignes[0].leur.unite, null);
  assert.equal(grande.lignes[0].leur.uniteSupposee, false);
});

test("rapprochement : identique sans IA, réponse de l'IA, postes d'un de ses devis, chapitres et « chez vous seulement »", () => {
  const ident = rapprochementsIdentiques(LEUR.lignes, [P("x1", "Peinture murs, dispersion", "m²", 21), P("x2", "Nettoyage", "pce", 50)], "bibliotheque");
  assert.deepEqual([...ident.keys()], [0], "même mots et même unité ; « Nettoyage » en pièces n'est pas en heures");
  const aDonner = positionsPourLeRapprochement(LEUR.lignes, LEUR.chapitres, new Set(ident.keys()));
  assert.equal(aDonner.length, 6);
  assert.equal(aDonner[0].row, 1);
  const ia = rapprochementsDeLIA([{ ...aDonner[0], matched_item_id: "a2", confidence: "haute", note: "ok" }, { ...aDonner[1], matched_item_id: "inconnu", confidence: "haute", note: null }], [PLAFONDS], "bibliotheque");
  assert.deepEqual([...ia.keys()], [1]);
  assert.equal(reunir(ident, ia).get(0)?.confiance, "identique");
  assert.deepEqual(
    postesDuDevis("q1", [
      { cfc: null, designation: "A", quantity: 2, unit: "m2", matched_item_id: "a1", item_label: null, unit_price: 10, total: 20, confidence: null, source: null, note: null },
      { cfc: null, designation: "B", quantity: 1, unit: null, matched_item_id: null, item_label: null, unit_price: null, total: null, confidence: null, source: null, note: null },
    ]),
    [{ id: "devis:q1:0", designation: "A", unite: "m2", prix: 10, article: "a1" }],
  );
  const d = devis([C({ numero: "1", titre: "Charpente", montant: "1000.00" }), C({ numero: "2", titre: "Couverture", montant: "500.00" })]);
  const { rapprochements, chezVousSeulement } = compositionsParChapitre(
    d.lignes,
    [{ ...P("d0", "Chevrons", "m", 10), quantite: 50 }, { ...P("d1", "Tuiles", "m2", 40), quantite: 10 }, { ...P("d2", "Échafaudage", "fft", 900), quantite: 1 }],
    new Map([[0, 0], [1, 1]]),
  );
  assert.equal(rapprochements.get(1)?.postes?.[0].poste.id, "d1");
  assert.deepEqual(chezVousSeulement.map((p) => p.id), ["d2"]);
  const c = comparer({ devis: d, rapprochements });
  assert.equal(c.lignes[0].vous?.prix, 500);
});

test("deuxième relecture, défauts 3 et 10 : rabais d'un chapitre ; tout en alerte ; écarts de ±24 % ; leur prix à 0", () => {
  const d = devis([
    C({ titre: "A", montant: "500.00", lignes: [L({ designation: "a", quantite: "10", unite: "m2", prix_unitaire: "100.00", montant: "1000.00" }), L({ designation: "Rabais A", sorte: "deduction", montant: "-500.00" })] }),
    C({ titre: "B", montant: "1000.00", lignes: [L({ designation: "b", quantite: "10", unite: "m2", prix_unitaire: "100.00", montant: "1000.00" })] }),
  ], { total_ht: "1500.00" });
  const c = comparer({ devis: d, rapprochements: new Map([[0, sur(P("x", "a", "m2", 50))], [2, sur(P("y", "b", "m2", 100))]]) });
  assert.equal(c.lignes[0].leur.prixNet, 50, "le rabais de A reste dans A");
  assert.equal(c.lignes[2].leur.prixNet, 100, "B n'en reçoit rien");
  assert.match(c.signaux.join(" "), /Un chapitre a sa propre déduction/);
  // Toutes les lignes comparées en alerte : la phrase invite à confirmer.
  const a = devis([C({ lignes: [L({ designation: "A", quantite: "1", unite: "pce", prix_unitaire: "100.00", montant: "100.00" })] })]);
  const ca = comparer({ devis: a, rapprochements: new Map([[0, sur(P("a", "A", "pce", 500))]]) });
  assert.equal(ca.verdict.net, false);
  assert.equal(ca.verdict.phrase, "Pas encore de verdict : confirmez que la ligne à l'écart très grand est bien le même travail pour qu'elle compte.");
  // ±24 % : sous le seuil de « beaucoup », mais dans les deux sens : dit en un mot.
  const e = devis([C({ lignes: ["A", "B", "C"].map((n) => L({ designation: n, quantite: "1", unite: "pce", prix_unitaire: "1'000.00", montant: "1'000.00" })) })]);
  const ce = comparer({ devis: e, rapprochements: new Map([[0, sur(P("a", "A", "pce", 1240))], [1, sur(P("b", "B", "pce", 760))], [2, sur(P("c", "C", "pce", 1000))]]) });
  assert.ok(ce.verdict.net && !ce.verdict.prudence);
  assert.match(ce.verdict.phrase, /Des écarts dans les deux sens, selon les lignes\.$/);
  // Leur prix à 0 : « rien à comparer », pas « vous n'avez pas de prix ».
  const z = devis([C({ lignes: [L({ designation: "Offert", quantite: "1", unite: "pce", prix_unitaire: "0.00", montant: "0.00" })] })]);
  const cz = comparer({ devis: z });
  assert.equal(cz.lignes[0].etat, "a_la_main");
  assert.match(cz.lignes[0].raison!, /Leur prix est 0/);
});

test("leur ligne porte son numéro, son descriptif (passé par le filet des personnes) et ses cotes : six fenêtres se distinguent", () => {
  const lu = fabriquerDevis(
    {
      document: DOC,
      chapitres: [C({ lignes: [L({ numero: "3.1", designation: "Fenêtre PVC", complement: "Pos. F12 | triple vitrage | contact Paul Testeur", cotes: "1'200 x 1'300mm", quantite: "1", unite: "Pce(s)", prix_unitaire: "900.00", montant: "900.00" })] })],
      informations: [],
      lignes_illisibles: [],
    },
    { personnes: ["Paul Testeur"] },
  );
  assert.ok("devis" in lu);
  const l = comparer({ devis: lu.devis }).lignes[0];
  assert.equal(l.leur.numero, "3.1");
  assert.match(l.leur.complement!, /Pos\. F12 \| triple vitrage/);
  assert.doesNotMatch(l.leur.complement!, /Paul|Testeur/, "aucune personne dans le descriptif");
  assert.deepEqual(l.leur.cotes, { largeur_mm: 1200, hauteur_mm: 1300, surface_m2: 1.56 });
});

test("un seul compte des lignes sans prix (comparaison, signal, verdict, résumé), et la part hors du total dite", () => {
  const d = devis([
    C({ numero: "1", titre: "Travaux", lignes: [L({ designation: "Fenêtre", quantite: "2", unite: "Pce(s)", prix_unitaire: "500.00", montant: "1'000.00" }), L({ designation: "Store", quantite: "1", unite: "Pièces", prix_unitaire: "300.00", montant: "300.00" })] }),
    C({ numero: "2", titre: "Pour information", pour_information: true, lignes: [L({ designation: "Moustiquaire", quantite: "1", unite: "Pce(s)", prix_unitaire: "80.00", montant: "80.00" })] }),
  ]);
  const c = comparer({ devis: d, rapprochements: new Map([[d.lignes.findIndex((l) => l.designation === "Fenêtre"), sur(P("f", "Fenêtre PVC", "pce", 520))]]) });
  assert.equal(c.sansPrix.lignes, 2, "le store et la moustiquaire");
  assert.equal(c.sansPrix.horsTotal, 1);
  assert.equal(c.sansPrix.leur, 300, "le montant : celles du total seulement");
  assert.equal(c.sansPrix.part, Math.round((300 / 1300) * 10_000) / 10_000);
  assert.match(c.signaux[0], /^2 lignes sans prix chez vous, dont 1 hors du total ; celles du total font CHF 300\.00 du devis reçu \(23 %\)/);
  assert.equal(resumeDe(c).sans_prix_lignes, 2);
  // « Pce(s) » et « Pièces » : des pièces pour le moteur (la fenêtre se compare à un poste « pce »).
  assert.equal(c.lignes.find((l) => l.leur.designation === "Fenêtre")!.etat, "comparee");
  assert.ok(memesUnites("Pce(s)", "pce") && memesUnites("Pièces", "pce") && memesUnites("Jours", "j") && memesUnites("Jour(s)", "jour"));
  assert.ok(!memesUnites("Pce(s)", "m2"));
});

test("le résumé pour la liste : exactement la forme de la base, sans aucun texte ; relu tel quel", () => {
  const d = devis([C({ lignes: [L({ designation: "Fenêtre", quantite: "2", unite: "pce", prix_unitaire: "500.00", montant: "1'000.00" })] })]);
  const c = comparer({ devis: d, rapprochements: new Map([[0, sur(P("f", "Fenêtre PVC", "pce", 560))]]) });
  const r = resumeDe(c);
  assert.deepEqual(Object.keys(r).sort(), ["ecart", "en_alerte_lignes", "net", "part", "pct", "prudence", "sans_prix_lignes", "sans_prix_montant", "sens"]);
  assert.equal(r.net, true);
  assert.equal(r.sens, "plus_cher");
  assert.equal(r.pct, 12);
  assert.equal(r.ecart, 120);
  assert.equal(r.part, 1);
  assert.ok(!Object.values(r).some((v) => typeof v === "string" && v !== r.sens), "aucun texte");
  const lu = resumeLu("c1", JSON.parse(JSON.stringify(r)));
  assert.deepEqual(lu, { comparaisonId: "c1", verdict: { net: true, sens: "plus_cher", pct: 12, prudence: false }, partComparee: 1, sansPrix: 0, enAlerte: 0, enRapprochement: false });
  const sans = resumeDe(comparer({ devis: d }));
  assert.deepEqual([sans.net, sans.sens, sans.pct, sans.ecart, sans.sans_prix_lignes], [false, null, null, null, 1]);
  assert.equal(resumeLu("c1", null), null, "vide : à recalculer");
  assert.equal(resumeLu("c1", { net: true, sens: "autre", pct: 3, part: 1, sans_prix_lignes: 0, en_alerte_lignes: 0 }), null);
});

test("relecture : une seule source et un seul arrondi pour les montants (le total, le signal, le résumé)", () => {
  // Trois lignes de 10.00, total HT imprimé 29.99 : chaque ligne nette s'arrondit à 10.00, la somme exacte fait 29.99.
  const d = devis([C({ lignes: ["A", "B", "D"].map((x) => L({ designation: `Travail ${x}`, quantite: "1", unite: "pce", prix_unitaire: "10.00", montant: "10.00" })) })], { total_lignes: "30.00", arrondi: "-0.01", total_ht: "29.99" });
  const c = comparer({ devis: d });
  assert.equal(c.total.leur, 29.99);
  assert.equal(c.sansPrix.leur, 29.99);
  assert.match(c.signaux[0], /CHF 29\.99 du devis reçu/);
  assert.equal(resumeDe(c).sans_prix_montant, 29.99);
});

test("relecture : le résumé gardé est reposé s'il n'est plus celui qu'on calcule", () => {
  const d = devis([C({ lignes: [L({ designation: "Fenêtre", quantite: "2", unite: "pce", prix_unitaire: "500.00", montant: "1'000.00" })] })]);
  const avant = resumeDe(comparer({ devis: d, rapprochements: new Map([[0, sur(P("f", "Fenêtre PVC", "pce", 560))]]) }));
  // Son prix posé a changé (560 → 600) sans aucun geste : le résumé calculé diffère, il faut le reposer.
  const apres = resumeDe(comparer({ devis: d, rapprochements: new Map([[0, sur(P("f", "Fenêtre PVC", "pce", 600))]]) }));
  assert.equal(resumeAReposer(JSON.parse(JSON.stringify(avant)), avant), false);
  assert.equal(resumeAReposer(JSON.parse(JSON.stringify(avant)), apres), true);
  assert.equal(resumeAReposer(null, apres), true);
  assert.equal(resumeAReposer({ ...avant, autre: 1 }, avant), true);
});

test("relecture : jamais « 100 % » pour un écart qui ne l'est pas", () => {
  assert.equal(pctEntier(-0.997), -99.7);
  assert.equal(pctEntier(-1), -100);
  assert.equal(pctEntier(0.9997), 99.9);
  assert.equal(pctEntier(1.004), 100.4);
  assert.equal(pctEntier(0.134), 13);
  assert.equal(pctEntier(-0.996), -99.6);
});
