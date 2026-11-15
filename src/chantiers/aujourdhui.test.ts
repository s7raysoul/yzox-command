import assert from "node:assert/strict";
import { test } from "node:test";
import {
  detailNouveau,
  donneesPhrase,
  heure,
  jourLong,
  jourRelatif,
  nombreDebut,
  nomClient,
  phraseDuMatin,
  rangerAujourdhui,
  texteDe,
  type DonneesPhrase,
} from "./aujourdhui";
import type { ChiffresDuJour, LigneChantier, Liste } from "./rail";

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
  enBloc: 0,
  groupes: [],
  etapes: { nouveau: 0, garde: 0, contacte: 0, devis: 0, signe: 0 },
  horsRail: { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 0, hors_metier: 0, clos: 0, reserve: 0 },
};

const JOUR = "2026-11-15";

function phrase(chiffres: Partial<ChiffresDuJour>, autres: Partial<DonneesPhrase> = {}) {
  return texteDe(phraseDuMatin({ jour: JOUR, chiffres: { ...ZERO, ...chiffres }, joursOffres: [], aRelire: null, enAttente: null, ...autres }));
}

test("dates : jour long, jour relatif, heure de Zurich", () => {
  assert.equal(jourLong("2026-11-15"), "dimanche 15 novembre");
  assert.equal(jourLong("2026-12-01"), "mardi 1er décembre");
  assert.equal(jourRelatif("2026-11-15", JOUR), "aujourd'hui");
  assert.equal(jourRelatif("2026-11-16", JOUR), "demain");
  assert.equal(jourRelatif("2026-11-17", JOUR), "après-demain");
  assert.equal(jourRelatif("2026-11-18", JOUR), "mercredi 18 novembre");
  assert.equal(heure("2026-11-16T11:00:00+00:00"), "12 h 00");
  assert.equal(heure("2026-07-16T07:05:00+00:00"), "9 h 05");
});

test("nombres : en lettres jusqu'à dix en début de phrase, en chiffres au-delà", () => {
  assert.equal(nombreDebut(3, true), "Trois");
  assert.equal(nombreDebut(1, true), "Une");
  assert.equal(nombreDebut(1), "Un");
  assert.equal(nombreDebut(10), "Dix");
  assert.equal(nombreDebut(68), "68");
});

test("nom du client : sans le tiret qui traîne", () => {
  assert.equal(nomClient("Jean-Pierre Kuntzer -"), "Jean-Pierre Kuntzer");
  assert.equal(nomClient("  "), null);
  assert.equal(nomClient(null), null);
});

test("phrase du matin : les chiffres du 15 novembre, dans l'ordre, en phrases courtes", () => {
  const texte = phrase(
    {
      offresARendre: 4,
      offresADecider: 4,
      aTrier: 68,
      enBloc: 82,
      enAttenteInfos: 9,
      questionsAEnvoyer: 1,
      questionsProchainDelai: "2026-11-17",
      devisACompleter: 1,
    },
    {
      joursOffres: ["2026-11-16", "2026-11-16", "2026-11-17", "2026-11-16"],
      enAttente: { lettres: 4, offres: 5 },
      devisACompleter: { client: "Jean-Pierre Kuntzer -", prix: 1 },
    },
  );
  assert.equal(
    texte,
    "Trois offres sont à rendre demain, une après-demain. 68 nouveaux chantiers sont à trier. Les questions d'une offre sont à envoyer d'ici mardi 17 novembre. Neuf lettres et offres attendent des informations. Le devis de Jean-Pierre Kuntzer attend un prix.",
  );
});

test("phrase du matin : ce qui presse et ce qui est prêt est en gras", () => {
  const phrases = phraseDuMatin({
    jour: JOUR,
    chiffres: { ...ZERO, offresARendre: 1, aTrier: 2, aRelire: 2 },
    joursOffres: ["2026-11-15"],
    aRelire: { lettres: 2, offres: 0 },
    enAttente: null,
  });
  assert.deepEqual(
    phrases.map((p) => p.filter((m) => m.fort).map((m) => m.texte)),
    [["Une offre"], ["Deux nouveaux chantiers"], ["Deux lettres"]],
  );
  assert.equal(texteDe(phrases), "Une offre est à rendre aujourd'hui. Deux nouveaux chantiers sont à trier. Deux lettres sont prêtes à relire et envoyer.");
});

test("phrase du matin : pas de phrase pour un zéro, singuliers justes", () => {
  assert.equal(phrase({ aTrier: 1 }), "Un nouveau chantier est à trier.");
  assert.equal(phrase({ aRelire: 1 }, { aRelire: { lettres: 0, offres: 1 } }), "Une offre est prête à relire et envoyer.");
  assert.equal(phrase({ enAttenteInfos: 1 }, { enAttente: { lettres: 1, offres: 0 } }), "Une lettre attend des informations.");
  assert.equal(phrase({ devisAEnvoyer: 1 }, { clientDevisAEnvoyer: "Marie Dupont" }), "Le devis de Marie Dupont attend d'être envoyé.");
  assert.equal(phrase({ devisAEnvoyer: 3 }), "Trois devis attendent d'être envoyés.");
  assert.equal(phrase({ devisACompleter: 1 }, { devisACompleter: { client: null, prix: 2 } }), "Un devis attend 2 prix.");
  assert.equal(phrase({ relances: 2 }), "Deux relances sont à faire.");
  assert.equal(
    phrase({ questionsAEnvoyer: 2, questionsProchainDelai: "2026-11-16" }),
    "Les questions de 2 offres sont à envoyer, les premières d'ici demain.",
  );
  assert.equal(phrase({ questionsAEnvoyer: 1, questionsProchainDelai: null }), "Les questions d'une offre sont prêtes à envoyer.");
});

test("phrase du matin : jours des offres qui ne font pas le compte, la phrase générale avec le nombre de la base", () => {
  assert.equal(phrase({ offresARendre: 4 }, { joursOffres: ["2026-11-16"] }), "Quatre offres sont à rendre d'ici après-demain.");
});

test("phrase du matin : sortes qui ne font pas le compte, le mot général", () => {
  assert.equal(phrase({ aRelire: 3 }, { aRelire: { lettres: 1, offres: 0 } }), "Trois lettres et offres sont prêtes à relire et envoyer.");
});

test("phrase du matin : l'essentiel d'abord, la suite dite plus petit", () => {
  const phrases = phraseDuMatin({
    jour: JOUR,
    chiffres: { ...ZERO, aTrier: 3, enAttenteInfos: 2, devisACompleter: 1 },
    joursOffres: [],
    aRelire: null,
    enAttente: null,
  });
  assert.deepEqual(phrases.map((p) => Boolean(p.secondaire)), [false, true, true]);
  const seules = phraseDuMatin({ jour: JOUR, chiffres: { ...ZERO, devisACompleter: 1 }, joursOffres: [], aRelire: null, enAttente: null });
  assert.deepEqual(seules.map((p) => Boolean(p.secondaire)), [false]);
});

test("phrase du matin : rien à faire, une phrase calme", () => {
  assert.equal(phrase({}), "Rien ne presse aujourd'hui. Les nouveaux chantiers arriveront avec la prochaine collecte.");
  assert.equal(phrase({ enBloc: 82 }), "Rien ne presse aujourd'hui. 82 chantiers peuvent être mis de côté d'un coup.");
});

test("phrase du matin : aucun mot maison", () => {
  const texte = phrase(
    { offresARendre: 2, aTrier: 5, aRelire: 2, questionsAEnvoyer: 1, enAttenteInfos: 3, devisAEnvoyer: 1, devisACompleter: 1, relances: 1 },
    { joursOffres: ["2026-11-16", "2026-11-17"] },
  );
  assert.doesNotMatch(texte, /liasse|trou|visa|J-\d|CFC|Mètre/i);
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
    commune: "Neuchâtel",
    titre: "Villa",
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
    ...extra,
  };
}

test("rangement : chaque liste est lue dans la ligne, une ligne peut être dans deux listes", () => {
  const lignes = [
    ligne("a", ["offres_a_rendre", "offres_a_decider", "nouveau"], { sorte: "appel_offres", echeance: { type: "offre", jour: "2026-11-16", instant: null } }),
    ligne("b", ["a_trier", "nouveau"]),
    ligne("c", ["questions_a_envoyer", "en_attente_infos", "garde"], { sorte: "appel_offres" }),
    ligne("d", ["devis_a_completer", "devis"], { client: "Jean-Pierre Kuntzer -", prixManquants: 1 }),
    ligne("e", ["a_trier", "nouveau"]),
  ];
  const vue = rangerAujourdhui({ lignes, suite: false });
  assert.deepEqual(vue.aRendre.map((l) => l.cle), ["a"]);
  assert.deepEqual(vue.aTrier.map((l) => l.cle), ["b", "e"]);
  assert.deepEqual(vue.questions.map((l) => l.cle), ["c"]);
  assert.deepEqual(vue.enAttente.map((l) => l.cle), ["c"]);
  assert.deepEqual(vue.devis.map((l) => l.cle), ["d"]);
  assert.deepEqual(vue.parEtape.nouveau.map((l) => l.cle), ["a", "b", "e"]);
  assert.equal(vue.complete, true);
  const d = donneesPhrase(JOUR, { ...ZERO, offresARendre: 1, devisACompleter: 1, enAttenteInfos: 1 }, vue);
  assert.deepEqual(d.joursOffres, ["2026-11-16"]);
  assert.deepEqual(d.enAttente, { lettres: 0, offres: 1 });
  assert.deepEqual(d.devisACompleter, { client: "Jean-Pierre Kuntzer -", prix: 1 });
});

test("détail de Nouveau : l'écart entre la carte À trier et l'étape se lit d'un coup d'œil", () => {
  assert.equal(detailNouveau({ ...ZERO, offresADecider: 4, aTrier: 68, etapes: { ...ZERO.etapes, nouveau: 72 } }), "Nouveau 72 : 4 offres à rendre et 68 à trier.");
  assert.equal(detailNouveau({ ...ZERO, offresADecider: 4, aTrier: 68, etapes: { ...ZERO.etapes, nouveau: 72 } }, false), "4 offres à rendre et 68 à trier.");
  assert.equal(detailNouveau({ ...ZERO, offresADecider: 0, aTrier: 68, etapes: { ...ZERO.etapes, nouveau: 68 } }), null);
});
