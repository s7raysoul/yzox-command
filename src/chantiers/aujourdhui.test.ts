import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dIci,
  detailNouveau,
  donneesPhrase,
  heure,
  entreprisesCochees,
  heureDelaiOffre,
  jourDelaiOffre,
  jourLong,
  jourMois,
  jourRelatif,
  jourZurich,
  motBlocage,
  nombreDebut,
  nombreEnLettres,
  lienLettre,
  lotsEnClair,
  manquesDesBloquees,
  manquesEnClair,
  rappelEnClair,
  deNom,
  delaiCourt,
  texteCollecte,
  listeCourte,
  montantProvisoire,
  nomClient,
  phraseDuMatin,
  quandDelaiOffre,
  rangerAujourdhui,
  texteDe,
  titreAffiche,
  type DonneesPhrase,
  type NombresNouveau,
} from "./aujourdhui";
import type { ChiffresDuJour, LigneChantier, Liste } from "./rail";

// Valeurs d'essai seulement : aucun nom de client ni de chantier réel.

const ZERO: ChiffresDuJour = {
  offresARendre: 0,
  offresADecider: 0,
  aTrier: 0,
  aRelire: 0,
  questionsAEnvoyer: 0,
  questionsProchainDelai: null,
  enAttenteInfos: 0,
  devisAEnvoyer: 0,
  devisACompleter: 0,
  relances: 0,
  offresGardeesARendre: 0,
  messagesClients: 0,
  messagesClientsDepuis: null,
  enBloc: 0,
  groupes: [],
  etapes: { nouveau: 0, garde: 0, contacte: 0, devis: 0, signe: 0 },
  horsRail: { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 0, hors_metier: 0, clos: 0, reserve: 0 },
  nouveauParNote: null,
  nouveauSansNote: 0,
  offresADeciderParNote: null,
  offresADeciderSansNote: 0,
  finProche: 0,
  nouveauxDuMatin: 0,
  nouveauxDuMatinParNote: null,
  nouveauxDuMatinSansNote: 0,
  noteMin: null,
  derniereCollecte: null,
};

const JOUR = "2026-11-15";

function phrase(chiffres: Partial<ChiffresDuJour>, autres: Partial<DonneesPhrase> = {}, jour = JOUR) {
  return texteDe(phraseDuMatin({ jour, chiffres: { ...ZERO, ...chiffres }, aRelire: null, enAttente: null, ...autres }));
}

test("dates : jour long, jour relatif, échéance dite d'une seule façon, heure de Zurich", () => {
  assert.equal(jourLong("2026-11-15"), "dimanche 15 novembre");
  assert.equal(jourLong("2026-12-01"), "mardi 1er décembre");
  assert.equal(jourRelatif("2026-11-15", JOUR), "aujourd'hui");
  assert.equal(jourRelatif("2026-11-16", JOUR), "demain");
  assert.equal(jourRelatif("2026-11-17", JOUR), "après-demain");
  assert.equal(jourRelatif("2026-11-18", JOUR), "mercredi 18 novembre");
  assert.equal(dIci("2026-11-17", JOUR), "d'ici après-demain");
  assert.equal(dIci("2026-11-20", JOUR), "d'ici vendredi 20 novembre");
  assert.equal(dIci("2026-11-15", JOUR), "aujourd'hui");
  assert.equal(heure("2026-11-16T11:00:00+00:00"), "12 h 00");
  assert.equal(heure("2026-07-16T07:05:00+00:00"), "9 h 05");
});

test("dates : changements de mois et d'année", () => {
  assert.equal(jourRelatif("2026-12-01", "2026-11-30"), "demain");
  assert.equal(jourRelatif("2026-12-02", "2026-11-30"), "après-demain");
  assert.equal(jourRelatif("2027-01-01", "2026-12-31"), "demain");
  assert.equal(jourRelatif("2027-01-02", "2026-12-31"), "après-demain");
  assert.equal(jourRelatif("2027-01-04", "2026-12-31"), "lundi 4 janvier");
  assert.equal(dIci("2027-01-01", "2026-12-30"), "d'ici après-demain");
  // Minuit à Zurich : 23 h 30 UTC le 31 décembre, c'est déjà le 1er janvier.
  assert.equal(jourZurich("2026-12-31T23:30:00+00:00"), "2027-01-01");
  assert.equal(heure("2026-12-31T23:30:00+00:00"), "0 h 30");
});

test("dates illisibles : rien ne s'affiche, jamais « undefined » ni « NaN »", () => {
  for (const abime of ["2026-11-17T11:00:00+00:00", "", "2026-02-30", "demain", null, undefined]) {
    assert.equal(jourRelatif(abime, JOUR), null, String(abime));
    assert.equal(jourLong(abime), null, String(abime));
    assert.equal(jourMois(abime), null, String(abime));
    assert.equal(dIci(abime, JOUR), null, String(abime));
  }
  assert.equal(heure("2026-11-17"), null);
  assert.equal(heure("pas une heure"), null);
  assert.equal(jourZurich("2026-11-17"), null);
});

test("délai d'offre : le jour et l'heure de la base, jamais l'horodatage lu comme un jour, minuit dit « avant minuit »", () => {
  assert.equal(jourDelaiOffre({ delaiOffreJour: "2026-11-18" }), "2026-11-18");
  assert.equal(jourDelaiOffre({ delaiOffreJour: "2026-11-18T11:00:00+00:00" }), null);
  assert.equal(jourDelaiOffre({ delaiOffreJour: null }), null);
  assert.equal(heureDelaiOffre({ delaiOffreHeure: "12:00" }), "12 h");
  assert.equal(heureDelaiOffre({ delaiOffreHeure: "09:05" }), "9 h 05");
  assert.equal(heureDelaiOffre({ delaiOffreHeure: "00:00" }), "0 h");
  // Une offre due à minuit pile : le jour d'avant et « 24:00 » (base) : « avant minuit ».
  assert.equal(heureDelaiOffre({ delaiOffreHeure: "24:00" }), "avant minuit");
  assert.equal(quandDelaiOffre({ delaiOffreJour: "2026-11-16", delaiOffreHeure: "24:00" }, JOUR), "Demain avant minuit");
  assert.equal(quandDelaiOffre({ delaiOffreJour: "2026-11-17", delaiOffreHeure: "16:30" }, JOUR), "Après-demain à 16 h 30");
  assert.equal(quandDelaiOffre({ delaiOffreJour: "abîmé", delaiOffreHeure: "16:30" }, JOUR), null);
  assert.equal(heureDelaiOffre({ delaiOffreHeure: "25:00" }), null);
  assert.equal(heureDelaiOffre({ delaiOffreHeure: null }), null);
  // La phrase avec un jour illisible : la phrase générale, jamais « undefined NaN ».
  const texte = phrase({ offresARendre: 1, offresGardeesARendre: 1 }, { joursARendre: [jourDelaiOffre({ delaiOffreJour: "abîmé" })] }, "2026-11-16");
  assert.equal(texte, "1 offre est à rendre d'ici après-demain.");
  assert.doesNotMatch(texte, /undefined|NaN/);
});

test("nombres : en chiffres partout, comme dans les cartes", () => {
  assert.equal(nombreDebut(3, true), "3");
  assert.equal(nombreDebut(1), "1");
  assert.equal(nombreEnLettres(2, true), "2");
  for (const n of [0, 21, 71, 80, 81, 100]) assert.equal(nombreEnLettres(n), String(n));
});

test("accords pour 0, 1, 21, 71, 80, 81, 100", () => {
  assert.equal(phrase({ aTrier: 0, enBloc: 0 }), "Rien ne presse aujourd'hui. Les nouveaux chantiers arriveront avec la prochaine collecte.");
  assert.equal(phrase({ aTrier: 1 }), "1 nouveau chantier est à trier.");
  for (const n of [21, 71, 80, 81, 100]) {
    assert.equal(phrase({ aTrier: n }), `${n} nouveaux chantiers sont à trier.`);
    assert.equal(phrase({ enAttenteInfos: n }), `${n} lettres et offres sont bloquées : il manque à qui écrire ou une information.`);
    assert.equal(phrase({ devisAEnvoyer: n }), `${n} chantiers ont un devis à envoyer.`);
    assert.equal(phrase({ relances: n }), `${n} relances sont à faire.`);
    assert.equal(phrase({ enBloc: n }), `Rien ne presse aujourd'hui. ${n} chantiers peuvent être mis de côté d'un coup.`);
  }
  assert.equal(phrase({ enBloc: 1 }), "Rien ne presse aujourd'hui. 1 chantier peut être mis de côté d'un coup.");
});

test("nom du client : sans le tiret qui traîne", () => {
  assert.equal(nomClient("[Essai] Marie Exemple -"), "[Essai] Marie Exemple");
  assert.equal(nomClient("  "), null);
  assert.equal(nomClient(null), null);
});

test("phrase du matin : les chiffres du 15 novembre, en chiffres, sans répéter les cartes, sauf ce qui presse", () => {
  const avec = (questions: string) =>
    phrase(
      { offresARendre: 6, offresADecider: 6, aTrier: 68, enBloc: 80, enAttenteInfos: 9, questionsAEnvoyer: 1, questionsProchainDelai: questions, devisACompleter: 1 },
      {
        joursADecider: ["2026-11-16", "2026-11-16", "2026-11-17", "2026-11-16", "2026-11-16", "2026-11-16"],
        enAttente: { lettres: 4, offres: 5 },
        communeQuestions: "[Essai] Commune",
        devisACompleter: { client: "[Essai] Marie Exemple -", prix: 1 },
      },
    );
  // Questions d'ici après-demain : elles pressent et restent dans la phrase.
  assert.equal(
    avec("2026-11-17"),
    "5 appels d'offres à décider ferment demain, 1 après-demain. 68 nouveaux chantiers sont à trier. Les questions pour l'offre de [Essai] Commune sont à poser d'ici après-demain.",
  );
  // Questions plus lointaines, lettres bloquées, devis : les cartes juste dessous les disent.
  assert.equal(avec("2026-11-25"), "5 appels d'offres à décider ferment demain, 1 après-demain. 68 nouveaux chantiers sont à trier.");
});

test("phrase du matin : offres gardées à rendre (nombre de la base)", () => {
  const texte = phrase(
    { offresARendre: 5, offresADecider: 2, offresGardeesARendre: 3 },
    { joursADecider: ["2026-11-16", "2026-11-16"], joursARendre: ["2026-11-16", "2026-11-17", "2026-11-17"] },
  );
  assert.equal(texte, "2 appels d'offres à décider ferment demain. 1 offre est à rendre demain, 2 après-demain.");
  assert.equal(phrase({ offresARendre: 1, offresADecider: 1 }, { joursADecider: ["2026-11-15"] }), "1 appel d'offres à décider ferme aujourd'hui.");
});

test("phrase du matin : jours qui ne font pas le compte ou illisibles, la phrase générale avec le nombre de la base", () => {
  assert.equal(phrase({ offresARendre: 4, offresADecider: 4 }, { joursADecider: ["2026-11-16"] }), "4 appels d'offres à décider ferment d'ici après-demain.");
  assert.equal(phrase({ offresARendre: 1, offresGardeesARendre: 1 }, { joursARendre: ["2026-11-17T11:00:00+00:00"] }), "1 offre est à rendre d'ici après-demain.");
});

test("phrase du matin : avec une entreprise choisie, elle commence par son nom", () => {
  assert.equal(phrase({ aTrier: 11 }, { entreprise: "Menuiserie" }), "Menuiserie : 11 nouveaux chantiers sont à trier.");
  assert.equal(
    phrase({ offresARendre: 1, offresADecider: 1 }, { entreprise: "Carrelage", joursADecider: ["2026-11-16"] }),
    "Carrelage : 1 appel d'offres à décider ferme demain.",
  );
  assert.equal(phrase({}, { entreprise: "Carrelage" }), "Carrelage : rien ne presse aujourd'hui. Les nouveaux chantiers arriveront avec la prochaine collecte.");
  assert.equal(phrase({}, { entreprise: "Carrelage", clients: { n: 1, nom: "[Essai] Marie Exemple" } }), "Carrelage : [Essai] Marie Exemple vous a écrit et attend votre réponse.");
});

test("phrase du matin : un client qui attend passe juste après les délais", () => {
  const texte = phrase({ offresARendre: 1, offresADecider: 1, aTrier: 2 }, { joursADecider: ["2026-11-16"], clients: { n: 2, nom: null } });
  assert.equal(texte, "1 appel d'offres à décider ferme demain. 2 clients attendent votre réponse. 2 nouveaux chantiers sont à trier.");
});

test("phrase du matin : ce qui presse et ce qui est prêt est en gras ; sans l'essentiel, la suite devient la phrase", () => {
  const phrases = phraseDuMatin({
    jour: JOUR,
    chiffres: { ...ZERO, offresARendre: 1, offresGardeesARendre: 1, aTrier: 2, aRelire: 2, enAttenteInfos: 1 },
    joursARendre: ["2026-11-15"],
    aRelire: { lettres: 2, offres: 0 },
    enAttente: null,
  });
  assert.deepEqual(phrases.map((p) => p.filter((m) => m.fort).map((m) => m.texte)), [["1 offre"], ["2 nouveaux chantiers"], ["2 lettres"]]);
  const seules = phraseDuMatin({ jour: JOUR, chiffres: { ...ZERO, devisACompleter: 1, enAttenteInfos: 2 }, aRelire: null, enAttente: null });
  assert.deepEqual(seules.map((p) => Boolean(p.secondaire)), [false, true]);
  // Sans la lecture des devis, le rail compte des chantiers : « chantier », et les mots de la page du devis (« Il manque »).
  assert.equal(texteDe(seules), "2 lettres et offres sont bloquées : il manque à qui écrire ou une information. 1 chantier a un devis où il manque 1 prix.");
});

test("phrase du matin : pas de phrase pour un zéro, singuliers justes", () => {
  assert.equal(phrase({ aRelire: 1 }, { aRelire: { lettres: 0, offres: 1 } }), "1 offre est prête à relire et envoyer.");
  assert.equal(phrase({ enAttenteInfos: 1 }, { enAttente: { lettres: 1, offres: 0 } }), "1 lettre est bloquée : il manque à qui écrire ou une information.");
  assert.equal(phrase({ devisAEnvoyer: 1 }, { clientDevisAEnvoyer: "[Essai] Marie Exemple" }), "Le devis de [Essai] Marie Exemple attend d'être envoyé.");
  // Le rail compte des chantiers : la phrase dit « chantiers », pas « devis » (« Vos devis » compte les devis).
  assert.equal(phrase({ devisAEnvoyer: 3 }), "3 chantiers ont un devis à envoyer.");
  assert.equal(phrase({ devisAEnvoyer: 1 }), "1 chantier a un devis à envoyer.");
  assert.equal(phrase({ devisACompleter: 1 }, { devisACompleter: { client: null, prix: 2 } }), "1 chantier a un devis où il manque 2 prix.");
  assert.equal(phrase({ devisACompleter: 2 }), "2 chantiers ont un devis où il manque des prix.");
  assert.equal(phrase({ relances: 2 }), "2 relances sont à faire.");
  assert.equal(phrase({ questionsAEnvoyer: 2, questionsProchainDelai: "2026-11-16" }), "Les questions de 2 offres sont à poser, les premières d'ici demain.");
  assert.equal(phrase({ questionsAEnvoyer: 1, questionsProchainDelai: null }), "Les questions d'une offre sont prêtes à poser.");
  assert.equal(phrase({ questionsAEnvoyer: 1, questionsProchainDelai: "abîmé" }), "Les questions d'une offre sont prêtes à poser.");
});

test("phrase du matin : sortes qui ne font pas le compte, le mot général", () => {
  assert.equal(phrase({ aRelire: 3 }, { aRelire: { lettres: 1, offres: 0 } }), "3 lettres et offres sont prêtes à relire et envoyer.");
});

test("phrase du matin : sous l'essentiel, seules les questions qui pressent restent", () => {
  const phrases = phraseDuMatin({
    jour: JOUR,
    chiffres: { ...ZERO, aTrier: 3, questionsAEnvoyer: 2, questionsProchainDelai: "2026-11-16", devisAEnvoyer: 1, devisACompleter: 2, relances: 1 },
    aRelire: null,
    enAttente: null,
  });
  assert.equal(texteDe(phrases), "3 nouveaux chantiers sont à trier. Les questions de 2 offres sont à poser, les premières d'ici demain.");
});

test("phrase du matin : aucun mot maison", () => {
  const texte = phrase(
    { offresARendre: 3, offresADecider: 1, offresGardeesARendre: 2, aTrier: 5, aRelire: 2, questionsAEnvoyer: 1, enAttenteInfos: 3, devisAEnvoyer: 1, devisACompleter: 1, relances: 1 },
    { joursADecider: ["2026-11-16"], joursARendre: ["2026-11-16", "2026-11-17"], clients: { n: 1, nom: null } },
  );
  assert.doesNotMatch(texte, /liasse|trou|visa|J-\d|CFC|Mètre|undefined|NaN/i);
});

test("mots des blocages : les mêmes partout", () => {
  assert.equal(motBlocage({ blocage: "sans_destinataire", prixManquants: 0 }), "Il manque à qui écrire");
  assert.equal(motBlocage({ blocage: "infos_manquantes", prixManquants: 0 }), "Il manque des informations");
  assert.equal(motBlocage({ blocage: "fiche_incomplete", prixManquants: 0 }), "Il manque vos coordonnées");
  assert.equal(motBlocage({ blocage: "prix_manquant", prixManquants: 1 }), "Il manque 1 prix");
  assert.equal(motBlocage({ blocage: "prix_manquant", prixManquants: 3 }), "Il manque 3 prix");
  assert.equal(motBlocage({ blocage: null, prixManquants: 0 }), null);
  assert.equal(montantProvisoire("CHF 136.80", true), "CHF 136.80 HT pour l'instant");
  assert.equal(montantProvisoire("CHF 136.80", false), "CHF 136.80 HT");
});

function ligne(cle: string, listes: Liste[], extra: Partial<LigneChantier> = {}): LigneChantier {
  return {
    cle,
    projectId: cle,
    quoteId: null,
    etape: (listes.find((l) => ["nouveau", "garde", "contacte", "devis", "signe"].includes(l)) as LigneChantier["etape"]) ?? null,
    horsRail: null,
    rang: 1,
    sousEtat: null,
    blocage: null,
    entreprises: [],
    sorte: "enquete",
    canton: "NE",
    commune: "[Essai] Commune",
    titre: "[Essai] Villa",
    architecte: null,
    client: null,
    echeance: null,
    finEnquete: null,
    delaiOffre: null,
    questions: null,
    relance: null,
    envoiPar: null,
    entreLe: null,
    aCompleter: 0,
    prixManquants: 0,
    groupe: null,
    tri: null,
    aRendre: false,
    aRelire: false,
    questionsAEnvoyer: false,
    enAttenteInfos: false,
    devisAEnvoyer: false,
    devisACompleter: false,
    relanceAFaire: false,
    listes,
    offreGardee: false,
    delaiOffreJour: null,
    delaiOffreHeure: null,
    prochainDelai: null,
    titreCourt: null,
    lots: [],
    taille: null,
    logements: null,
    devis: null,
    signeHt: null,
    lettre: null,
    entreprisesChantier: [],
    pertinenceMax: null,
    messageClient: null,
    noteTri: null,
    finProche: false,
    nouveauDuMatin: false,
    decisions: [],
    brouillons: [],
    notes: [],
    ...extra,
  };
}

test("rangement : chaque liste est lue dans la ligne, à décider et à rendre séparés", () => {
  const lignes = [
    ligne("a", ["offres_a_rendre", "offres_a_decider", "nouveau"], {
      sorte: "appel_offres",
      echeance: { type: "offre", jour: "2026-11-16", instant: null },
      delaiOffreJour: "2026-11-16",
    }),
    ligne("g", ["offres_a_rendre", "offres_gardees_a_rendre", "garde"], {
      sorte: "appel_offres",
      echeance: { type: "questions", jour: "2026-11-16", instant: null },
      delaiOffre: "2026-11-17T11:00:00+00:00",
      delaiOffreJour: "2026-11-17",
      offreGardee: true,
    }),
    ligne("b", ["a_trier", "nouveau"]),
    ligne("c", ["questions_a_envoyer", "en_attente_infos", "garde"], { sorte: "appel_offres" }),
    ligne("d", ["devis_a_completer", "devis"], { client: "[Essai] Marie Exemple -", prixManquants: 1 }),
    ligne("e", ["a_trier", "nouveau"]),
  ];
  const vue = rangerAujourdhui({ lignes, suite: false });
  assert.deepEqual(vue.aDecider.map((l) => l.cle), ["a"]);
  assert.deepEqual(vue.aRendre.map((l) => l.cle), ["g"]);
  assert.deepEqual(vue.aTrier.map((l) => l.cle), ["b", "e"]);
  assert.deepEqual(vue.questions.map((l) => l.cle), ["c"]);
  assert.deepEqual(vue.enAttente.map((l) => l.cle), ["c"]);
  assert.deepEqual(vue.devis.map((l) => l.cle), ["d"]);
  assert.deepEqual(vue.parEtape.nouveau.map((l) => l.cle), ["a", "b", "e"]);
  const d = donneesPhrase(JOUR, { ...ZERO, offresARendre: 2, offresADecider: 1, offresGardeesARendre: 1, devisACompleter: 1, enAttenteInfos: 1 }, vue, {
    entreprise: "Carrelage",
  });
  assert.deepEqual(d.joursADecider, ["2026-11-16"]);
  // Le délai d'offre, pas la date des questions.
  assert.deepEqual(d.joursARendre, ["2026-11-17"]);
  assert.deepEqual(d.enAttente, { lettres: 0, offres: 1 });
  assert.equal(d.communeQuestions, "[Essai] Commune");
  assert.deepEqual(d.devisACompleter, { client: "[Essai] Marie Exemple -", prix: 1 });
  assert.equal(d.entreprise, "Carrelage");
});

test("détail de Nouveau : l'écart entre la carte À trier et l'étape se lit d'un coup d'œil", () => {
  assert.equal(
    detailNouveau({ ...ZERO, offresADecider: 4, aTrier: 68, etapes: { ...ZERO.etapes, nouveau: 72 } }),
    "Nouveau 72 : 4 appels d'offres à décider, 68 à trier.",
  );
  assert.equal(detailNouveau({ ...ZERO, offresADecider: 1, aTrier: 68, etapes: { ...ZERO.etapes, nouveau: 69 } }, false), "1 appel d'offres à décider, 68 à trier.");
  assert.equal(detailNouveau({ ...ZERO, offresADecider: 0, aTrier: 68, etapes: { ...ZERO.etapes, nouveau: 68 } }), null);
});

const CHAUFFAGE = "00000000-0000-4000-8000-0000000000c1";
const PLATRERIE = "00000000-0000-4000-8000-0000000000c2";

test("entreprises cochées d'office : la règle de la base, et elle seule", () => {
  const e = (id: string, cochee: boolean, nonCochee: "hors_metier" | "deja_envoye" | null) => ({ id, score: 2, pertinence: "pertinent" as const, active: true, cochee, objet: false, nonCochee });
  assert.deepEqual(entreprisesCochees({ entreprisesChantier: [e(CHAUFFAGE, true, null), e(PLATRERIE, false, "hors_metier")] }), [CHAUFFAGE]);
  assert.deepEqual(entreprisesCochees({ entreprisesChantier: [e(PLATRERIE, false, "deja_envoye")] }), []);
});

test("ligne : titre court s'il existe, lots en clair, ce qui manque dit en clair, lien direct vers la lettre", () => {
  assert.equal(titreAffiche({ titreCourt: "Carrelage du préau", titre: "[Essai] Long titre officiel - lot 281" }), "Carrelage du préau");
  assert.equal(titreAffiche({ titreCourt: "  ", titre: "[Essai] Long titre" }), "[Essai] Long titre");
  assert.equal(titreAffiche({ titreCourt: null, titre: "[Essai] Long titre" }), "[Essai] Long titre");
  assert.equal(lotsEnClair(["248 Automatismes du bâtiment"]), "Lot 248 Automatismes du bâtiment");
  assert.equal(lotsEnClair(["281.6 Carrelages", "282.4 Revêtements"]), "Lots 281.6 Carrelages et 1 autre");
  assert.equal(lotsEnClair([]), null);
  assert.equal(manquesEnClair({ destinataire: true, fiche: 0, texte: 3 }), "Il manque à qui écrire et des informations dans le texte");
  assert.equal(manquesEnClair({ destinataire: false, fiche: 11, texte: 6 }), "Il manque vos coordonnées et des informations dans le texte");
  assert.equal(manquesEnClair({ destinataire: false, fiche: 0, texte: 1 }), "Il manque des informations dans le texte");
  assert.equal(manquesEnClair({ destinataire: false, fiche: 0, texte: 0 }), null);
  const lettre = (sorte: "offre" | "prise_de_contact" | "message_commun") => ({ id: "x", sorte, manques: { destinataire: false, fiche: 0, texte: 0 } });
  assert.equal(lienLettre({ projectId: "p1", lettre: lettre("message_commun"), entreprises: [CHAUFFAGE] }), "/projets/p1/contact");
  assert.equal(lienLettre({ projectId: "p1", lettre: lettre("offre"), entreprises: [CHAUFFAGE] }), `/chantiers/p1/offre/${CHAUFFAGE}?depuis=accueil`);
  // Lot 4 : une lettre de prise de contact s'ouvre sur l'écran « La lettre », sous le chantier.
  assert.equal(lienLettre({ projectId: "p1", lettre: lettre("prise_de_contact"), entreprises: [CHAUFFAGE] }), `/chantiers/p1/lettre/${CHAUFFAGE}?depuis=accueil`);
  assert.equal(lienLettre({ projectId: "p1", lettre: null, entreprises: [] }), "/chantiers/p1?depuis=accueil");
});

test("lettres bloquées : ce qui leur manque, dit en clair", () => {
  const avec = (destinataire: boolean, fiche: number, texte: number) => ({ lettre: { id: "x", sorte: "offre" as const, manques: { destinataire, fiche, texte } } });
  assert.equal(manquesDesBloquees([avec(true, 0, 3), avec(false, 11, 6)]), "à qui écrire, vos coordonnées ou des informations");
  assert.equal(manquesDesBloquees([avec(true, 0, 0)]), "à qui écrire");
  assert.equal(manquesDesBloquees([{ lettre: null }]), null);
  assert.equal(phrase({ enAttenteInfos: 2 }, { enAttente: { lettres: 2, offres: 0 }, manquesBloquees: "à qui écrire" }), "2 lettres sont bloquées : il manque à qui écrire.");
});

test("rappels de l'ancien calcul : libellés écrits par l'écran, élision juste", () => {
  assert.deepEqual(rappelEnClair("mise_en_route", "Remplissez la feuille des 6 entreprises", "Vos réponses rempliront 11 trous.", ["A", "B"]), {
    titre: "Complétez les coordonnées de vos entreprises",
    detail: "Elles servent dans vos lettres et vos offres.",
  });
  assert.equal(rappelEnClair("mise_en_route", "x", null, ["Uniform"]).titre, "Complétez les coordonnées d'Uniform");
  assert.equal(rappelEnClair("mise_en_route", "x", null, ["APS Concept Carrelage"]).titre, "Complétez les coordonnées d'APS Concept Carrelage");
  assert.equal(rappelEnClair("mise_en_route", "x", null, ["FS Chauffage et Sanitaire"]).titre, "Complétez les coordonnées de FS Chauffage et Sanitaire");
  assert.deepEqual(rappelEnClair("documents", "Renouvelez 2 documents", "Attestations expirées.", []), { titre: "Renouvelez 2 documents", detail: "Attestations expirées." });
  assert.equal(deNom("Alpha"), "d'Alpha");
  assert.equal(deNom("Hôtel"), "d'Hôtel");
});

test("délai court, collecte en retard, liste courte des entreprises", () => {
  assert.equal(delaiCourt({ delaiOffreJour: "2026-11-16", delaiOffreHeure: "12:00" }, JOUR), "Demain 12\u00a0h");
  assert.equal(delaiCourt({ delaiOffreJour: "2026-11-17", delaiOffreHeure: "16:30" }, JOUR), "Après-demain 16\u00a0h\u00a030");
  // Au-delà : la forme courte, l'heure entière (C1).
  assert.equal(delaiCourt({ delaiOffreJour: "2026-11-28", delaiOffreHeure: "20:57" }, JOUR), "Sam. 28\u00a0nov. 20\u00a0h\u00a057");
  assert.equal(delaiCourt({ delaiOffreJour: "2026-11-16", delaiOffreHeure: "24:00" }, JOUR), "Demain avant minuit");
  assert.equal(delaiCourt({ delaiOffreJour: "abîmé", delaiOffreHeure: "12:00" }, JOUR), null);
  assert.equal(texteCollecte("2026-11-06", JOUR), "Pas de nouveaux chantiers depuis 9 jours (dernière collecte le 6 novembre)");
  assert.equal(texteCollecte(null, JOUR), "Aucune collecte n'a encore réussi : pas de nouveaux chantiers.");
  assert.equal(listeCourte(["Chauffage", "Plâtrerie"]), "Chauffage et Plâtrerie");
  assert.equal(listeCourte(["Chauffage", "Carrelage", "Plâtrerie", "Charpente", "Menuiserie"], "Menuiserie"), "Menuiserie + 4 autres");
  assert.equal(listeCourte(["Chauffage", "Carrelage", "Plâtrerie"]), "Chauffage + 2 autres");
});

test("clients qui attendent une réponse : le nombre de la base, le nom quand il n'y en a qu'un", () => {
  const vue = rangerAujourdhui({ lignes: [ligne("m", ["messages_clients", "devis"], { client: "[Essai] Marie Exemple -" })], suite: false });
  assert.deepEqual(vue.clients.map((l) => l.cle), ["m"]);
  const d = donneesPhrase(JOUR, { ...ZERO, messagesClients: 1 }, vue);
  assert.deepEqual(d.clients, { n: 1, nom: "[Essai] Marie Exemple" });
  assert.equal(texteDe(phraseDuMatin(d)), "[Essai] Marie Exemple vous a écrit et attend votre réponse.");
});

test("préposition devant un nom court : élidée devant une voyelle ou un h, même après un crochet", async () => {
  const { prepositionDe } = await import("./aujourdhui");
  assert.equal(prepositionDe("Essai"), "d'");
  assert.equal(prepositionDe("[Essai] A"), "d'");
  assert.equal(prepositionDe("Uniform"), "d'");
  assert.equal(prepositionDe("Habitat"), "d'");
  assert.equal(prepositionDe("Menuiserie"), "de ");
  assert.equal(deNom("Uniform"), "d'Uniform");
});

test("lot 13 : la phrase du matin parle en notes ; les avis pas encore notés se disent à part, jamais « aucun noté 4 ou 5 »", async () => {
  const { phraseNouveauEnNotes, parNoteEnClair, nombresNouveau } = await import("./aujourdhui");
  const par = { "5": 456, "4": 443, "3": 80, "2": 8, "1": 99, "0": 231 };
  const zero = { "5": 0, "4": 0, "3": 0, "2": 0, "1": 0, "0": 0 };
  const base: NombresNouveau = { total: 1317, parNote: par, sansNote: 0, matin: 0, matinParNote: null, matinSansNote: 0 };
  const dire = (n: Partial<NombresNouveau>) => {
    const p = phraseNouveauEnNotes({ ...base, ...n });
    return p ? texteDe([p]) : null;
  };
  assert.equal(parNoteEnClair(par), "456 notés 5, 443 notés 4, 80 notés 3, 338 en dessous");
  assert.equal(parNoteEnClair({ ...par, "5": 1, "3": 0 }, 1), "1 noté 5, 443 notés 4, 338 en dessous, 1 pas encore noté");
  assert.equal(dire({}), "Nouveau : 456 notés 5, 443 notés 4, 80 notés 3, 338 en dessous.");
  assert.equal(dire({ parNote: zero, sansNote: 12, total: 12 }), "Nouveau : 12 pas encore notés.", "jamais « Nouveau : . »");
  const matin = { "5": 7, "4": 5, "3": 1, "2": 0, "1": 2, "0": 0 };
  assert.equal(dire({ matin: 15, matinParNote: matin }), "12 nouveaux avis notés 4 ou 5 ce matin, 1317 en tout.");
  assert.equal(dire({ matin: 18, matinParNote: matin, matinSansNote: 3 }), "12 nouveaux avis notés 4 ou 5 ce matin (et 3 pas encore notés), 1317 en tout.");
  assert.equal(dire({ matin: 15, matinParNote: zero, matinSansNote: 15 }), "15 nouveaux avis ce matin, pas encore notés ; 1317 en tout.");
  assert.equal(dire({ matin: 5, matinParNote: { ...zero, "1": 3 }, matinSansNote: 2 }), "5 nouveaux avis ce matin, aucun noté 4 ou 5, 2 pas encore notés ; 1317 en tout.");
  assert.equal(dire({ total: 0 }), null);
  // La source d'aujourd'hui (ChiffresDuJour) passe par un adaptateur : la phrase ne la lit pas directement.
  assert.deepEqual(nombresNouveau({ ...ZERO, etapes: { ...ZERO.etapes, nouveau: 3 }, nouveauSansNote: 3, nouveauParNote: zero }), {
    total: 3, parNote: zero, sansNote: 3, matin: 0, matinParNote: null, matinSansNote: 0,
  });
});

test("la fin d'enquête sur chaque ligne : « Fin d'enquête ven. 20 nov. », orangée à 3 jours ou moins", async () => {
  const { finEnqueteCourte } = await import("./aujourdhui");
  assert.deepEqual(finEnqueteCourte({ sorte: "enquete", finEnquete: "2026-11-20" }, "2026-11-16"), { texte: "Fin d'enquête ven. 20\u00a0nov.", presse: false });
  assert.deepEqual(finEnqueteCourte({ sorte: "enquete", finEnquete: "2026-11-19" }, "2026-11-16"), { texte: "Fin d'enquête jeu. 19\u00a0nov.", presse: true });
  assert.equal(finEnqueteCourte({ sorte: "enquete", finEnquete: "2026-11-17" }, "2026-11-16")?.texte, "Fin d'enquête demain");
  assert.equal(finEnqueteCourte({ sorte: "enquete", finEnquete: "2026-11-10" }, "2026-11-16"), null);
  assert.equal(finEnqueteCourte({ sorte: "appel_offres", finEnquete: null }, "2026-11-16"), null);
});

test("phrase courte de l'accueil (G14) : le premier jour, la première famille, deux phrases au plus, sans les notes", () => {
  const lettres = { lettres_a_relire: 2, est_elle_partie: 0, offres_a_preparer: 1, lettres_a_imprimer: 3, a_relancer: 0 };
  assert.equal(
    phrase(
      { offresARendre: 15, offresADecider: 15, aTrier: 1320, nouveauParNote: { 5: 458, 4: 443, 3: 80 }, nouveauSansNote: 339 } as Partial<ChiffresDuJour>,
      { joursADecider: [...Array(11).fill("2026-11-15"), "2026-11-16", ...Array(3).fill("2026-11-17")], lettres, court: true },
    ),
    "11 appels d'offres ferment aujourd'hui. 2 lettres et 1 offre à préparer.",
  );
  assert.equal(phrase({ aTrier: 12 }, { lettres: null, court: true }), "12 nouveaux chantiers sont à trier.");
  // Contrôle d'ensemble (G2) : quand quelque chose presse, le nombre de Nouveau ne se dit pas dans la phrase (il est dans son
  // bloc ; « Faire le tour » dit combien sont à décider).
  assert.equal(
    phrase({ offresARendre: 4, offresADecider: 4, aTrier: 1235 } as Partial<ChiffresDuJour>, { joursADecider: Array(4).fill("2026-11-15"), lettres: null, court: true }),
    "4 appels d'offres ferment aujourd'hui.",
  );
});

test("étape 7 : les relances des devis et des messages communs restent quand « Vos lettres et offres » est lue", async () => {
  const { vueHorsLettres, phraseDuMatin, texteDe } = await import("./aujourdhui");
  type L = Parameters<typeof vueHorsLettres>[0]["relances"][number];
  const l = (o: Partial<L>) => ({ projectId: null, quoteId: null, questions: null, commune: null, ...o }) as unknown as L;
  const relances = [
    l({ projectId: "p-lettre" }), // une lettre déjà dans « À relancer »
    l({ projectId: "p-devis", quoteId: "q1" }), // un devis envoyé : toujours là
    l({ projectId: "p-lettre", quoteId: "q2" }), // un devis du même chantier : toujours là
    l({ projectId: "p-commun" }), // un message commun : la famille ne le compte pas
  ];
  const questions = [l({ projectId: "p-offre", questions: "2026-11-20" }), l({ projectId: "p-autre", questions: "2026-11-18", commune: "Essai" })];
  const lignes = [
    { famille: "a_relancer", project_id: "p-lettre" },
    { famille: "offres_a_preparer", project_id: "p-offre" },
  ];
  const hors = vueHorsLettres({ relances, questions }, lignes);
  assert.deepEqual(
    hors.relances.map((r) => [r.projectId, r.quoteId]),
    [
      ["p-devis", "q1"],
      ["p-lettre", "q2"],
      ["p-commun", null],
    ],
  );
  assert.deepEqual(hors.questions.map((q) => q.projectId), ["p-autre"]);
  // Aucune lettre à dire : les relances hors lettres viennent en tête (comme « N relances sont à faire » avant).
  const lettres = { lettres_a_relire: 0, est_elle_partie: 0, offres_a_preparer: 0, lettres_a_imprimer: 0, a_relancer: 0 };
  const texte = texteDe(
    phraseDuMatin({
      jour: JOUR,
      chiffres: { ...ZERO, relances: 4 },
      aRelire: null,
      enAttente: null,
      lettres,
      horsLettres: { relancesDevis: 2, relancesAutres: 1, questions: 0, questionsProchain: null, communeQuestions: null },
    }),
  );
  assert.match(texte, /2 devis sont à relancer\./);
  assert.match(texte, /1 relance de message commun est à faire\./);
});

test("étape 10 : avec une entreprise choisie, les appels d'offres à décider disent combien sont bien notés pour elle", () => {
  const parNote = { "5": 1, "4": 1, "3": 3, "2": 2, "1": 1, "0": 1 } as const;
  assert.equal(
    phrase({ offresARendre: 9, offresADecider: 9, offresADeciderParNote: parNote }, { entreprise: "Carrelage", court: true, joursADecider: Array(9).fill(JOUR) }),
    "Carrelage : 9 appels d'offres ferment aujourd'hui, dont 2 bien notés.",
  );
  // En « Toutes » : la phrase d'avant.
  assert.equal(phrase({ offresARendre: 9, offresADecider: 9, offresADeciderParNote: parNote }, { court: true, joursADecider: Array(9).fill(JOUR) }), "9 appels d'offres ferment aujourd'hui.");
  const aucun = { "5": 0, "4": 0, "3": 1, "2": 0, "1": 0, "0": 0 } as const;
  assert.equal(phrase({ offresARendre: 1, offresADecider: 1, offresADeciderParNote: aucun }, { entreprise: "Carrelage", court: true, joursADecider: [JOUR] }), "Carrelage : 1 appel d'offres ferme aujourd'hui, pas bien noté.");
});

test("étape 10 : sur plusieurs jours, « dont … bien notés » porte sur le total, dit d'ici après-demain", () => {
  const parNote = { "5": 0, "4": 1, "3": 1, "2": 1, "1": 0, "0": 0 } as const;
  assert.equal(
    phrase({ offresARendre: 3, offresADecider: 3, offresADeciderParNote: parNote }, { entreprise: "Carrelage", court: true, joursADecider: ["2026-11-16", "2026-11-17", "2026-11-17"] }),
    "Carrelage : 3 appels d'offres ferment d'ici après-demain, dont 1 bien noté.",
  );
});

test("phrase du matin : les devis de la lecture par état, « Est-il parti ? » au même nombre que « Vos devis »", async () => {
  const { devisDuMatin } = await import("@/quotes/etat-devis");
  const ligne = (aFinir: string, client: string | null, prix = 0) => ({ aFinir, client, prixManquants: prix }) as never;
  const p = {
    listes: { a_finir: [ligne("envoi_non_confirme", "Jean-Pierre Kuntzer"), ligne("prix_manquant", null, 2), ligne("pret", "[Essai] Marie"), ligne("lecture", null)], a_relancer: [], envoye: [], signe: [], perdu: [] },
    nombres: { a_finir: 4, a_relancer: 0, envoye: 0, signe: 0, perdu: 0, questions: 0, envoisAConfirmer: 1 },
  } as never;
  const d = devisDuMatin(p);
  assert.deepEqual(d, { aEnvoyer: 1, clientAEnvoyer: "[Essai] Marie", aCompleter: 1, completer: { client: null, prix: 2 }, aRelancer: 0, aConfirmer: 1, clientAConfirmer: "Jean-Pierre Kuntzer" });
  const texte = phrase({ devisAEnvoyer: 9, devisACompleter: 9 }, { devis: d });
  assert.match(texte, /Le devis de Jean-Pierre Kuntzer est-il parti \? Confirmez-le\./);
  assert.match(texte, /Le devis de \[Essai\] Marie attend d'être envoyé\./);
  assert.match(texte, /Il manque 2 prix à 1 devis\./);
  assert.doesNotMatch(texte, /9 devis/);
});

test("phrase du matin et carte « Vos devis » : une seule règle ; un devis dont la question attend n'est ni à envoyer ni à relancer, sauf « Est-il parti ? »", async () => {
  const { devisDuMatin, lignesDeVosDevis } = await import("@/quotes/etat-devis");
  const ligne = (aFinir: string | null, client: string, questionLe: string | null = null, prix = 0) => ({ aFinir, client, questionLe, prixManquants: prix, questions: questionLe ? 1 : 0 }) as never;
  const p = {
    listes: {
      a_finir: [
        ligne("pret", "[Essai] A", "2026-11-17"),
        ligne("pret", "[Essai] B"),
        ligne("prix_manquant", "[Essai] C", "2026-11-17", 1),
        ligne("envoi_non_confirme", "[Essai] D", "2026-11-17"),
      ],
      a_relancer: [ligne(null, "[Essai] E", "2026-11-16"), ligne(null, "[Essai] F")],
      envoye: [ligne(null, "[Essai] G", "2026-11-15")],
      signe: [],
      perdu: [],
    },
    nombres: { a_finir: 4, a_relancer: 2, envoye: 1, signe: 0, perdu: 0, aTraiter: 7, questions: 4, envoisAConfirmer: 1 },
  } as never;
  const carte = lignesDeVosDevis(p);
  const d = devisDuMatin(p);
  // La phrase compte exactement ce que la carte montre.
  assert.deepEqual([d.aEnvoyer, d.aCompleter, d.aRelancer, d.aConfirmer], [carte.aEnvoyer.length, carte.aCompleter.length, carte.aRelancer.length, carte.parti.length]);
  assert.deepEqual([d.aEnvoyer, d.clientAEnvoyer, d.aCompleter, d.aRelancer], [1, "[Essai] B", 0, 1]);
  // « Est-il parti ? » reste, même avec une question qui attend.
  assert.deepEqual([d.aConfirmer, d.clientAConfirmer], [1, "[Essai] D"]);
  assert.deepEqual(carte.questions.map((l) => l.client), ["[Essai] A", "[Essai] C", "[Essai] D", "[Essai] E", "[Essai] G"]);
  assert.equal(carte.total, carte.aFinir.length + carte.parti.length + carte.aRelancer.length + carte.questions.length);
});
