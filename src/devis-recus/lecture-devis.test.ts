import assert from "node:assert/strict";
import { test } from "node:test";
import {
  consigneDevis,
  controlerLigne,
  cotesLues,
  fabriquerDevis,
  libelleDuDevis,
  lireReponseDevis,
  phraseDesTotaux,
  rangDeLecture,
  SCHEMA_DEVIS,
  titreDuChapitre,
  type ChapitreImprime,
  type DevisLu,
  type DocumentImprime,
  type LectureDevisIA,
  type LigneImprimeeDevis,
} from "./lecture-devis";

// Des devis inventés, de la même forme que les quatre remis par le patron le 11.12.2026 (aucun de leurs noms, prix ni textes).

const DOC: DocumentImprime = {
  type_document: "devis", raison_autre: "aucune", entreprise: "Exemple Bois Sàrl", localite: "Villeneuve-Essai", numero: "", date: "2026-03-02",
  nature: ["charpente"], commune: "", monnaie: "CHF", total_lignes: "", rabais: [], arrondi: "", total_ht: "", escompte_pct: "",
  tva_pct: "", tva_montant: "", total_ttc: "",
};
const LIGNE: LigneImprimeeDevis = {
  numero: "", designation: "Travail", complement: "", cotes: "", quantite: "", unite: "", prix_unitaire: "", montant: "", sorte: "poste", hors_total: false,
};
const ligne = (l: Partial<LigneImprimeeDevis>): LigneImprimeeDevis => ({ ...LIGNE, ...l });
const chapitre = (c: Partial<ChapitreImprime>): ChapitreImprime => ({ numero: "", titre: "", montant: "", pour_information: false, travaux: [], lignes: [], ...c });
const lecture = (document: Partial<DocumentImprime>, chapitres: ChapitreImprime[], extra: Partial<LectureDevisIA> = {}): LectureDevisIA => ({
  document: { ...DOC, ...document }, chapitres, informations: [], lignes_illisibles: [], ...extra,
});
const devis = (l: LectureDevisIA, o?: Parameters<typeof fabriquerDevis>[1]): DevisLu => {
  const r = fabriquerDevis(l, o);
  assert.ok("devis" in r, JSON.stringify(r));
  return r.devis;
};
const controle = (d: DevisLu, nom: string) => d.controles.find((c) => c.nom === nom)?.etat;

test("forme 1 : chapitres chiffrés seuls, travaux sans prix, chapitres « pour information » entre parenthèses, hors du total", () => {
  const d = devis(
    lecture({ numero: "N° 2026 0042", total_ht: "12 345.00", tva_pct: "8.10", tva_montant: "999.94", total_ttc: "13 344.94" }, [
      chapitre({ numero: "1", titre: "Installation:", montant: "1 200.00", travaux: [{ numero: "1 1", texte: "Échafaudage aux normes" }] }),
      chapitre({ numero: "2", titre: "Pour information: (non additionné dépose)", montant: "(800.00)", pour_information: true, travaux: [{ numero: "2 1", texte: "Dépose d'un revêtement" }] }),
      chapitre({ numero: "3", titre: "Cloisons: (rez+étage)", montant: "8 645.00", travaux: [{ numero: "3 1", texte: "Fourniture et pose d'une charpente 2 pans" }, { numero: "3 2", texte: "Dim. 900/2000, 4 pièces, prix achat 300.- TTC" }] }),
      chapitre({ numero: "4", titre: "Portes:", montant: "2 500.00" }),
    ]),
  );
  assert.equal(d.numero, "20260042");
  assert.equal(d.lignes.length, 4);
  assert.ok(d.lignes.every((l) => l.niveau === "chapitre" && l.sorte === "forfait" && l.quantite === 1));
  assert.equal(d.lignes[1].hors_total, true);
  assert.equal(d.lignes[1].montant, 800, "les parenthèses ne font pas un montant négatif");
  assert.equal(d.lignes[1].designation, "Dépose (pour information)");
  assert.equal(d.lignes[2].designation, "Cloisons (rez+étage)");
  assert.deepEqual(d.lignes[2].travaux, ["Fourniture et pose d'une charpente 2 pans", "Dim. 900/2000, 4 pièces, prix achat 300.- TTC"]);
  assert.equal(d.somme_lignes, 12345);
  assert.equal(controle(d, "lignes"), "juste");
  // 12 345 × 8.1 % = 999.945 : imprimée 999.94 (tronquée) ; acceptée à un centime.
  assert.equal(controle(d, "tva"), "juste");
  assert.equal(controle(d, "ttc"), "juste");
  assert.equal(d.facteur_net, 1);
  assert.equal(d.verdict, "juste");
  assert.equal(phraseDesTotaux(d.verdict), "Les totaux tombent juste.");
});

test("forme 2 : quantité et prix dans une case, sans unité, cotes, arrondi négatif, « Montant net » = TTC", () => {
  const d = devis(
    lecture({ numero: "D555001 / 12345-Exemple-Village", total_lignes: "1'777.75", arrondi: "-0.20", total_ht: "1'777.55", tva_pct: "8.10 %", tva_montant: "143.98", total_ttc: "1'921.53" }, [
      chapitre({
        lignes: [
          ligne({ numero: "1", designation: "Store à lamelles électrique", complement: "repère 3 et 4", cotes: "1'500 x 1'200mm", prix_unitaire: "2 x 500.10", montant: "1'000.20" }),
          ligne({ numero: "2", designation: "Store à lamelles électrique", cotes: "2'000 x 1'000mm", quantite: "1", unite: "Pièces", prix_unitaire: "777.55", montant: "777.55" }),
        ],
      }),
    ]),
  );
  assert.equal(d.numero, "D555001", "sans la référence de projet");
  assert.equal(d.lignes[0].quantite, 2);
  assert.equal(d.lignes[0].prix_unitaire, 500.1);
  assert.equal(d.lignes[0].unite, null);
  assert.deepEqual(d.lignes[0].cotes, { largeur_mm: 1500, hauteur_mm: 1200, surface_m2: 1.8 });
  assert.equal(controle(d, "lignes"), "juste");
  assert.equal(controle(d, "ajustements"), "juste");
  assert.equal(controle(d, "ttc"), "juste");
  assert.equal(d.facteur_net, 0.999887);
  assert.equal(d.verdict, "juste");
});

test("forme 3 et 4 : groupes avec sous-total, groupe à 0 compté comme élément sans prix, informations à part", () => {
  const d = devis(
    lecture({ numero: "S00099", total_ht: "CHF 5 290,00", tva_pct: "8,1", tva_montant: "CHF 428,49", total_ttc: "CHF 5 718,49" }, [
      chapitre({
        titre: "Base",
        montant: "CHF 4 650,00",
        lignes: [
          ligne({ designation: "Pergola bioclimatique", quantite: "1,00", unite: "Pce(s)", prix_unitaire: "CHF 3 650,00", montant: "CHF 3 650,00" }),
          ligne({ designation: "Installation sur site", quantite: "1,00", unite: "Jours", prix_unitaire: "CHF 1 000,00", montant: "CHF 1 000,00" }),
        ],
      }),
      chapitre({ titre: "Compléments lumière", montant: "CHF 640,00", lignes: [ligne({ designation: "Éclairage LED", quantite: "16,00", unite: "m", prix_unitaire: "CHF 40,00", montant: "CHF 640,00" })] }),
      chapitre({ titre: "Compléments fermeture", montant: "CHF 0,00" }),
    ], { informations: [{ texte: "Surface totale des cadres", quantite: "21.50", unite: "m2" }] }),
  );
  assert.equal(d.lignes.length, 4, "le groupe à 0 est un élément");
  assert.equal(d.lignes[3].controle, "sans prix");
  assert.equal(d.lignes[3].montant, 0);
  assert.equal(d.chapitres[0].controle, "juste");
  assert.equal(d.somme_lignes, 5290);
  assert.equal(d.verdict, "juste");
  assert.deepEqual(d.informations, [{ texte: "Surface totale des cadres", quantite: 21.5, unite: "m2" }]);
});

test("défaut 5 : un chapitre « sur demande » ou à trois décimales devient un élément illisible, jamais perdu", () => {
  const d = devis(lecture({ total_ht: "1 000.00" }, [
    chapitre({ numero: "1", titre: "Charpente", montant: "1 000.00" }),
    chapitre({ numero: "2", titre: "Ferblanterie", montant: "sur demande" }),
    chapitre({ numero: "3", titre: "Velux", montant: "3000.005" }),
  ]));
  assert.equal(d.lignes.length, 3);
  assert.deepEqual(d.lignes.map((l) => l.controle), ["juste", "illisible", "illisible"]);
  assert.match(d.lignes[1].explication!, /illisible sur le devis reçu/);
  assert.equal(d.verdict, "juste", "les totaux tombent juste sur ce qui se lit");
});

test("défaut 1 : un rabais sur sa propre ligne entre dans le facteur (total HT ÷ lignes brutes)", () => {
  const d = devis(lecture({ total_ht: "9'000.00" }, [
    chapitre({
      lignes: [
        ligne({ designation: "Crépi", quantite: "100", unite: "m2", prix_unitaire: "100.00", montant: "10'000.00" }),
        ligne({ designation: "Rabais", sorte: "deduction", montant: "-1'000.00" }),
      ],
    }),
  ]));
  assert.equal(d.somme_lignes, 9000);
  assert.equal(d.somme_brute, 10000);
  assert.equal(d.facteur_net, 0.9);
  assert.equal(d.lignes[1].montant, -1000);
  assert.equal(d.verdict, "juste");
  // Un montant négatif d'une ligne qui n'est pas dite déduction en est une.
  const e = controlerLigne(ligne({ designation: "Geste commercial", quantite: "1", prix_unitaire: "-200.00", montant: "-200.00" }), 0);
  assert.equal(e.sorte, "deduction");
  assert.equal(e.montant, -200);
  assert.match(e.explication!, /compté comme une déduction/);
});

test("défaut 3 : des lignes TVA comprise sont reconnues et ramenées hors TVA ; un écart rend le facteur inconnu", () => {
  const d = devis(lecture({ total_ttc: "10'000.00", tva_pct: "8.1", tva_montant: "749.31" }, [
    chapitre({ lignes: [ligne({ designation: "Peinture", quantite: "100", unite: "m2", prix_unitaire: "100.00", montant: "10'000.00" })] }),
  ]));
  assert.equal(d.lignes_ttc, true);
  assert.equal(controle(d, "tva"), "juste");
  assert.equal(d.facteur_net, 0.925069);
  const faux = devis(lecture({ total_lignes: "10'000.00", total_ht: "9'000.00", tva_pct: "8.1", tva_montant: "729.00", total_ttc: "9'729.00" }, [
    chapitre({ lignes: [ligne({ designation: "Peinture", quantite: "100", unite: "m2", prix_unitaire: "100.00", montant: "10'000.00" })] }),
  ]));
  assert.equal(controle(faux, "ajustements"), "écart");
  assert.equal(faux.facteur_net, null);
  assert.equal(faux.verdict, "écart");
  assert.match(faux.notes.join(" "), /comparés tels qu'imprimés/);
});

test("contrôles : une ligne qui ne tombe pas juste, un sous-total faux, un rabais général : tout est gardé et dit", () => {
  const d = devis(
    lecture({ total_lignes: "1 000.00", rabais: [{ pourcent: "5", montant: "50.00" }], total_ht: "950.00" }, [
      chapitre({
        titre: "Murs",
        montant: "1 000.00",
        lignes: [
          ligne({ designation: "Peinture", quantite: "10", unite: "m2", prix_unitaire: "60.00", montant: "660.00" }),
          ligne({ designation: "Rebouchage", quantite: "4", unite: "h", prix_unitaire: "85.00", montant: "340.00" }),
        ],
      }),
      chapitre({ titre: "Options", lignes: [ligne({ designation: "Seconde couche", sorte: "option", quantite: "10", unite: "m2", prix_unitaire: "12.00", montant: "120.00" })] }),
    ]),
  );
  assert.equal(d.lignes.length, 3, "aucune ligne écartée");
  assert.equal(d.lignes[0].controle, "écart");
  assert.match(d.lignes[0].explication!, /10 × 60 = 600, montant imprimé 660/);
  assert.equal(d.lignes[2].hors_total, true);
  assert.equal(controle(d, "ajustements"), "juste");
  assert.equal(d.facteur_net, 0.95);
  const faux = devis(lecture({}, [chapitre({ titre: "Murs", montant: "700.00", lignes: [ligne({ designation: "Peinture", quantite: "10", unite: "m2", prix_unitaire: "60.00", montant: "600.00" })] })]));
  assert.equal(controle(faux, "chapitre"), "écart");
  assert.equal(faux.facteur_net, null);
});

test("une ligne : prix déduit, montant calculé, prix seul, illisible sans citer la valeur, forfait par l'unité", () => {
  assert.equal(controlerLigne(ligne({ quantite: "4", montant: "100.00" }), 0).controle, "déduit");
  const c = controlerLigne(ligne({ quantite: "3", prix_unitaire: "33.33" }), 0);
  assert.equal(c.controle, "calculé");
  assert.equal(c.montant, 99.99);
  assert.equal(controlerLigne(ligne({ unite: "h", prix_unitaire: "95.00" }), 0).quantite, null);
  const i = controlerLigne(ligne({ quantite: "1,500", prix_unitaire: "10.00", montant: "15.00" }), 0);
  assert.equal(i.controle, "illisible");
  assert.equal(i.explication, "quantité illisible sur le devis reçu");
  assert.equal(controlerLigne(ligne({ quantite: "1", unite: "gl", montant: "500.00" }), 0).sorte, "forfait");
  assert.equal(controlerLigne(ligne({ quantite: "3", prix_unitaire: "10.33", montant: "31.00" }), 0).controle, "juste");
});

test("défaut 2 : formes fermées ; aucun texte de l'IA ni valeur brute dans les raisons et les notes", () => {
  const d = devis(
    lecture(
      {
        numero: "D-118 Villa Testeur", date: "le 2 avril", monnaie: "francs", commune: "1000 Village-Essai", localite: "ch. des Essais 4, 1000 Ville",
        nature: ["charpente", "couverture"], entreprise: "Paul Testeur Charpente, tél. 079 123 45 67",
      },
      [chapitre({ montant: "100.00", titre: "Chez M Dupont" })],
      { lignes_illisibles: [{ texte: "Fenêtre M. Exemple 12.?0", raison: "chiffre_douteux" }] },
    ),
    { personnes: ["Paul Testeur"], localites: new Set(["village essai", "ville"]) },
  );
  assert.equal(d.numero, "D-118");
  assert.equal(d.commune, "Village-Essai");
  assert.equal(d.localite, null);
  assert.deepEqual(d.nature, ["charpente", "couverture"]);
  assert.equal(d.entreprise, "Entreprise non lue", "un nom connu dans la raison sociale : vide, avec une note");
  assert.deepEqual(d.notes, ["entreprise non gardée : elle nommait une personne", "monnaie illisible, CHF retenu", "date illisible"]);
  const inconnu = devis(lecture({ entreprise: "Jean Exemple Charpente Sàrl, tél. 079 123 45 67" }, [chapitre({ montant: "100.00" })]));
  assert.equal(inconnu.entreprise, "Jean Exemple Charpente Sàrl, tél.", "une raison individuelle d'une personne inconnue reste une entreprise ; le téléphone part");
  assert.equal(devis(lecture({ entreprise: "M. Exemple, menuiserie" }, [chapitre({ montant: "100.00" })])).entreprise, "Entreprise non lue");
  assert.equal(d.lignes[0].designation, "Chez [personne]");
  assert.equal(d.lignes[1].designation, "Fenêtre [personne] 12.?0");
  assert.equal(d.lignes[1].explication, "ligne mise de côté à la lecture : un chiffre douteux");
  assert.equal(libelleDuDevis({ entreprise: "Exemple SA", date: "2026-04-02", nature: ["charpente", "couverture"] }), "Exemple SA, 02.04.2026, charpente, couverture");
  const r = fabriquerDevis(lecture({ type_document: "autre", raison_autre: "brochure" }, []));
  assert.deepEqual(r, { pasUnDevis: "C'est une brochure sans prix." });
});

test("pas un devis : devis d'une entreprise du groupe ; entreprise non lue : le devis est gardé, avec une note", () => {
  assert.deepEqual(fabriquerDevis(lecture({ entreprise: "Groupe Essai SA" }, []), { groupe: ["Groupe Essai"] }), { pasUnDevis: "C'est un devis d'une de vos entreprises, pas celui d'une autre entreprise." });
  const d = devis(lecture({ entreprise: " " }, [chapitre({ montant: "100.00" })]));
  assert.equal(d.entreprise, "Entreprise non lue");
  assert.deepEqual(d.notes, ["entreprise non lue sur le devis"]);
});

const T = (doc: Partial<DocumentImprime>, montants: string[], extra: Partial<LigneImprimeeDevis> = {}) =>
  devis(lecture(doc, [chapitre({ lignes: montants.map((m) => ligne({ quantite: "1", unite: "pce", prix_unitaire: m, montant: m, ...extra })) })]));

test("deuxième relecture, défaut 1 : un arrondi ou un rabais posé après la TVA", () => {
  const a = T({ total_ht: "1000.00", tva_pct: "8.1", tva_montant: "81.00", arrondi: "-0.03", total_ttc: "1080.95" }, ["1000.00"]);
  assert.deepEqual(a.controles.map((c) => c.etat), ["juste", "juste", "juste"], JSON.stringify(a.controles));
  assert.equal(a.verdict, "juste");
  const b = T({ total_ht: "1000.00", tva_pct: "8.1", tva_montant: "81.00", rabais: [{ pourcent: "2", montant: "21.62" }], total_ttc: "1059.38" }, ["1000.00"]);
  assert.equal(b.verdict, "juste");
  assert.equal(b.facteur_net, 0.98, "le rabais sur le TTC porte sur le HT dans la même proportion");
});

test("deuxième relecture, défaut 2 : lignes TTC avec un arrondi ; sans taux lisible, jamais TTC", () => {
  const d = T({ arrondi: "-1.45", total_ttc: "1000.00", tva_pct: "8.1", tva_montant: "74.93" }, ["1001.45"]);
  assert.equal(d.lignes_ttc, true);
  assert.equal(d.verdict, "juste");
  assert.equal(d.facteur_net, 0.923731);
  const sansTaux = T({ total_ttc: "10'000.00", tva_montant: "749.31" }, ["10'000.00"]);
  assert.equal(sansTaux.lignes_ttc, false);
});

test("deuxième relecture, défaut 3 : le rabais d'un chapitre reste dans son chapitre", () => {
  const d = devis(lecture({ total_ht: "1500.00" }, [
    chapitre({ titre: "A", montant: "500.00", lignes: [ligne({ designation: "a", quantite: "10", unite: "m2", prix_unitaire: "100.00", montant: "1000.00" }), ligne({ designation: "Rabais A", sorte: "deduction", montant: "-500.00" })] }),
    chapitre({ titre: "B", montant: "1000.00", lignes: [ligne({ designation: "b", quantite: "10", unite: "m2", prix_unitaire: "100.00", montant: "1000.00" })] }),
  ]));
  assert.equal(d.facteur_net, 1);
  assert.equal(d.verdict, "juste");
});

test("deuxième relecture, défaut 4 : deux rabais généraux ; un facteur nul ou négatif est refusé", () => {
  const d = T({ total_lignes: "1000.00", rabais: [{ pourcent: "10", montant: "" }, { pourcent: "5", montant: "" }], total_ht: "855.00" }, ["1000.00"]);
  assert.equal(d.verdict, "juste");
  assert.equal(d.facteur_net, 0.855);
  assert.equal(d.rabais_montant, 145);
  assert.equal(d.rabais_pct, null, "deux rabais : pas un seul pour-cent");
  const negatif = devis(lecture({}, [chapitre({ lignes: [ligne({ designation: "a", quantite: "1", unite: "pce", prix_unitaire: "100.00", montant: "100.00" }), ligne({ designation: "Rabais", sorte: "deduction", montant: "-300.00" })] })]));
  assert.equal(negatif.facteur_net, null);
  assert.equal(negatif.verdict, "écart");
  assert.match(negatif.notes.join(" "), /sans verdict net/);
});

test("réponse de l'IA : forme sûre, valeurs fermées ; incomplète ou inconnue : erreur ; titres ; cotes", () => {
  assert.ok("erreur" in lireReponseDevis(null));
  assert.ok("erreur" in lireReponseDevis({ document: { type_document: "devis" } }));
  assert.ok("erreur" in lireReponseDevis({ document: { type_document: "facture" }, chapitres: [] }));
  const l = lireReponseDevis({
    document: { type_document: "devis", entreprise: 3, nature: ["charpente", "inventé", "charpente"], raison_autre: "texte libre" },
    chapitres: [{ titre: "A", lignes: [{ sorte: "inconnue", hors_total: "oui" }] }],
    lignes_illisibles: [{ texte: "x", raison: "un texte libre" }],
  });
  assert.ok(!("erreur" in l));
  assert.equal(l.document.entreprise, "3");
  assert.deepEqual(l.document.nature, ["charpente"]);
  assert.equal(l.document.raison_autre, "autre");
  assert.equal(l.lignes_illisibles[0].raison, "autre");
  assert.equal(l.chapitres[0].lignes[0].sorte, "poste");
  assert.equal(titreDuChapitre("Pour information: (non additionné pergola)"), "Pergola (pour information)");
  assert.equal(titreDuChapitre("Charpente:"), "Charpente");
  assert.deepEqual(cotesLues("Dim. 60/90 cm"), { largeur_mm: 600, hauteur_mm: 900 });
  assert.equal(cotesLues("sans cotes"), null);
});

test("consigne et schéma : personnes, formes fermées, récapitulation, pages sans prix, numéro de position", () => {
  const c = consigneDevis(["Groupe Essai SA"]);
  for (const m of ["jamais, dans aucun champ, le nom", "référence de projet", "récapitulation", "pages sans prix", "Statistiques", "« 3 x 412.50 »", "Groupe Essai SA", "Montant net", "première colonne", "forme juridique", "choisis dans la liste"]) {
    assert.ok(c.includes(m), m);
  }
  assert.deepEqual(SCHEMA_DEVIS.required, ["document", "chapitres", "informations", "lignes_illisibles"]);
  assert.ok(!("objet" in SCHEMA_DEVIS.properties.document.properties), "plus d'objet en texte libre");
  assert.ok(SCHEMA_DEVIS.properties.document.properties.nature.items.enum.length > 30);
  assert.equal(rangDeLecture({ erreur: "x" }), 0);
  assert.equal(rangDeLecture({ pasUnDevis: "x" }), 1);
});
