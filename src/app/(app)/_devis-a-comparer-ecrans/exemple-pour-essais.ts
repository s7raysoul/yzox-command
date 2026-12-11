import type { LigneEcran, Ouverte } from "./ecran";

// Données d'EXEMPLE pour les essais de rendu des écrans « Devis à comparer » : jamais écrites dans une base, jamais lues par
// une page. Aucun nom réel : « Entreprise A ». Les phrases reprennent celles du moteur (src/devis-recus/comparaison.ts) pour
// que l'écran se lise comme en vrai.

const ID = "00000000-0000-4000-8000-0000000000";
const ligne = (rang: number, l: Partial<LigneEcran> & Pick<LigneEcran, "etat" | "leur">): LigneEcran => ({
  rang,
  niveau: "ligne",
  chapitre: 0,
  sorte: "poste",
  raison: null,
  hors_total: false,
  vous: null,
  propose: null,
  ecart: null,
  sens: null,
  alerte: null,
  horsVerdict: false,
  ...l,
});
const leur = (designation: string, quantite: number | null, unite: string | null, prix: number | null) => ({
  designation,
  quantite,
  unite,
  prix,
  prixNet: prix,
  montantNet: prix !== null && quantite !== null ? Math.round(prix * quantite * 100) / 100 : prix,
  prixAuM2: null,
  uniteSupposee: false,
  numero: null,
  complement: null,
  cotes: null,
});
const poste = (id: string, designation: string, unite: string, prix: number) => ({ id, designation, unite, prix, article: id });

export const LIGNES_EXEMPLE: LigneEcran[] = [
  ligne(0, {
    etat: "comparee",
    leur: leur("Fenêtre PVC 2 vantaux, oscillo-battant, 1'200 × 1'400 mm", 4, "pce", 1020),
    vous: { trace: "bibliotheque", prix: 1150, unite: "pce", poste: poste(`${ID}a1`, "Fenêtre PVC 2 vantaux, jusqu'à 2 m²", "pce", 1150), postes: null, designation: null, par: "haute" },
    ecart: { prixFr: 130, pct: 13, montantFr: 520 },
    sens: "plus_cher",
  }),
  ligne(1, {
    etat: "sans_prix",
    leur: leur("Porte d'entrée vitrée avec partie fixe, serrure 3 points", 1, null, 2650),
    raison: "Unité non imprimée sur le devis reçu : une pièce est supposée. Vous n'avez pas de prix : aucun poste proche dans vos prix. Donnez le vôtre pour la comparer.",
  }),
  ligne(2, {
    etat: "sans_prix",
    leur: leur("Store à lamelles motorisé", 3, "pce", 905),
    propose: { origine: "bibliotheque", confiance: "moyenne", poste: poste(`${ID}a2`, "Store à lamelles, manuel", "pce", 780) },
    raison: "Vous n'avez pas de prix sûr : « Store à lamelles, manuel » est proposé, à confirmer, ou donnez votre prix.",
  }),
  ligne(3, {
    etat: "a_la_main",
    leur: leur("Installation sur le chantier", 1, "j", 2800),
    vous: { trace: "bibliotheque", prix: 92, unite: "h", poste: poste(`${ID}a3`, "Régie monteur", "h", 92), postes: null, designation: null, par: "haute" },
    raison: "Unité différente : j chez eux, h chez vous.",
  }),
  ligne(4, {
    etat: "comparee",
    leur: leur("Tablette de fenêtre aluminium", 6, "m", 48),
    vous: { trace: "bibliotheque", prix: 115, unite: "m", poste: poste(`${ID}a4`, "Tablette alu thermolaquée", "m", 115), postes: null, designation: null, par: "identique" },
    ecart: { prixFr: 67, pct: 140, montantFr: 402 },
    sens: "beaucoup_plus_cher",
    alerte: "Écart très grand : vérifiez que c'est le même travail et la même unité. Hors du verdict tant que vous ne l'avez pas confirmé.",
    horsVerdict: true,
    raison: null,
  }),
  ligne(5, {
    etat: "comparee",
    leur: leur("Fenêtre 1 vantail, basculant", 2, "pce", 395),
    vous: { trace: "saisi", prix: 380, unite: "pce", poste: null, postes: null, designation: "Fenêtre PVC 1 vantail, petit format", par: "patron" },
    ecart: { prixFr: -15, pct: -4, montantFr: -30 },
    sens: "meme_niveau",
  }),
  ligne(6, {
    niveau: "chapitre",
    chapitre: 1,
    sorte: "forfait",
    etat: "sans_prix",
    leur: { designation: "Charpente du toit", quantite: null, unite: null, prix: 29800, prixNet: 29800, montantNet: 29800, prixAuM2: null, uniteSupposee: false, numero: null, complement: null, cotes: null },
    raison: "Vous n'avez pas de prix pour ce chapitre : donnez votre total, ou composez-le avec vos postes.",
  }),
];

export const OUVERTE_EXEMPLE: Ouverte = {
  comparaisonId: `${ID}c1`,
  devisId: `${ID}d1`,
  companyId: `${ID}e1`,
  cible: "prix_poses",
  quoteId: null,
  projectId: null,
  architecteId: null,
  libelle: "Entreprise A, 26.03.2026, fenêtres, stores",
  devis: {
    entreprise: "Entreprise A",
    localite: null,
    numero: null,
    date: "2026-03-26",
    nature: ["fenêtres", "stores"],
    commune: null,
    monnaie: "CHF",
    total_lignes: null,
    rabais_pct: null,
    rabais_montant: null,
    arrondi: null,
    total_ht: 41000,
    escompte_pct: null,
    tva_pct: 8.1,
    tva_montant: null,
    total_ttc: null,
    somme_lignes: 41000,
    somme_brute: 41000,
    lignes_ttc: false,
    facteur_net: 1,
    verdict: "juste",
    controles: [],
    informations: [],
    notes: [],
  },
  chapitres: [
    { rang: 0, numero: "1", titre: "Fenêtres et stores", montant: null, hors_total: false, forfait: false, controle: null },
    { rang: 1, numero: "2", titre: "Charpente du toit", montant: 29800, hors_total: false, forfait: true, controle: null },
  ],
  comparaison: {
    lignes: LIGNES_EXEMPLE,
    total: { leur: 41000, lignes: 7 },
    comparees: { lignes: 2, leur: 4870, vous: 5360, part: 0.1188 },
    sansPrix: { lignes: 3, horsTotal: 0, leur: 35165, part: 0.8577 },
    aLaMain: { lignes: 1, leur: 2800, part: 0.0683 },
    enAlerte: { lignes: 1, leur: 288 },
    aPart: { lignes: 0, leur: 0, vous: 0 },
    prixAuM2Ensemble: null,
    signaux: [
      "3 lignes sans prix chez vous, CHF 35'165.00 du devis reçu (86 %) : donnez votre prix pour les comparer.",
      "1 ligne à comparer à la main : la raison est sur chaque ligne.",
      "1 ligne à l'écart très grand (CHF 288.00 du devis reçu) : hors du verdict tant que vous n'avez pas confirmé que c'est le même travail.",
    ],
    verdict: {
      net: false,
      phrase: "Pas encore de verdict : vous avez un prix pour 12 % du montant du devis reçu seulement (2 lignes sur 7). Donnez vos prix sur les 3 lignes sans prix pour obtenir un verdict. Confirmez que la ligne à l'écart très grand est bien le même travail pour qu'elle compte.",
    },
    interne: null,
  },
  enRapprochement: false,
  devisEfface: false,
};

/** Le même devis une fois ses prix donnés : un verdict net. */
export const OUVERTE_AVEC_VERDICT: Ouverte = {
  ...OUVERTE_EXEMPLE,
  comparaison: {
    ...OUVERTE_EXEMPLE.comparaison,
    verdict: { net: true, sens: "plus_cher", pct: 13, ecartFr: 5330, prudence: false, phrase: "Vous êtes 13 % plus cher (+ CHF 5'330.00 sur CHF 41'000.00), sur 6 lignes sur 7, soit 93 % du montant du devis reçu." },
  },
};
