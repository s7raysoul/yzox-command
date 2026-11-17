import assert from "node:assert/strict";
import { test } from "node:test";
import type { LigneDuTour } from "./lecture-tour";
import type { EntrepriseConcernee, Liste } from "./rail";
import {
  apresGeste,
  boutonsDuTour,
  decisionsDuTour,
  courante,
  debutTour,
  echeanceCarte,
  estFini,
  passer,
  questionDuTour,
  sorteEnClair,
  texteAvancement,
  texteBoutonTour,
  apresEcartGroupe,
  TEXTE_GROUPE_PERIME,
  texteFin,
  texteGroupe,
  traits,
} from "./tour";

// « Faire le tour » (lot 6) : données simulées seulement (« [Essai] »), aucun chantier réel.
const JOUR = "2026-11-17";

const entreprise = (id: string, extra: Partial<EntrepriseConcernee> = {}): EntrepriseConcernee =>
  ({ id, score: 3, pertinence: null, active: true, cochee: true, objet: false, nonCochee: null, ...extra }) as EntrepriseConcernee;

// Une ligne du tour telle que lireLigneDuTour la rend (20261117510000 : la lettre qui a pu partir, par entreprise).
function ligne(cle: string, listes: Liste[], extra: Partial<LigneDuTour> = {}): LigneDuTour {
  return {
    deposant: null,
    deposantQualite: null,
    lettreAPuPartir: false,
    lettresAPuPartirPour: [],
    cle,
    projectId: cle,
    quoteId: null,
    etape: "nouveau",
    horsRail: null,
    rang: 1,
    sousEtat: null,
    blocage: null,
    entreprises: ["A"],
    sorte: "enquete",
    canton: "NE",
    commune: `[Essai] ${cle}`,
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
    entreprisesChantier: [entreprise("A"), entreprise("B")],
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

const enquete = (cle: string, fin: string, note: number | null, extra: Partial<LigneDuTour> = {}) => ligne(cle, ["nouveau", "a_trier"], { finEnquete: fin, noteTri: note, ...extra });
const offre = (cle: string, jour: string, instant: string, note: number | null) =>
  ligne(cle, ["nouveau", "offres_a_decider"], { sorte: "appel_offres", delaiOffreJour: jour, delaiOffre: instant, delaiOffreHeure: "12:00", noteTri: note, canton: "GE" });


test("tour : un geste ou « Passer » mène à la suivante ; « Passer » n'est pas une décision", () => {
  let e = debutTour(["a", "b", "c"]);
  assert.equal(courante(e), "a");
  assert.equal(texteAvancement(e), "1 sur 3");
  assert.deepEqual(traits(e), ["courant", "a_venir", "a_venir"]);
  e = apresGeste(e, "a");
  e = passer(e, "b");
  assert.equal(courante(e), "c");
  assert.equal(texteAvancement(e), "3 sur 3");
  // Une passée n'a pas la couleur d'une décision (ergonome 2, N12).
  assert.deepEqual(traits(e), ["fait", "passe", "courant"]);
  // Une décision annulée compte comme passée, comme dans le bilan.
  assert.deepEqual(traits(e, new Set(["a"])), ["passe", "passe", "courant"]);
  // Un geste arrivé pour une autre décision que celle montrée (un double appui) ne fait rien.
  assert.equal(apresGeste(e, "a"), e);
  e = apresGeste(e, "c");
  assert.equal(estFini(e), true);
  assert.equal(courante(e), null);
  assert.equal(texteAvancement(e), "3 sur 3");
  assert.deepEqual(e.decidees, ["a", "c"]);
  assert.deepEqual(e.passees, ["b"]);
});

test("tour : la fin dit ce qui reste, avec le nombre de Nouveau, et les décisions passées", () => {
  assert.deepEqual(texteFin({ reste: 17, decidees: 12, passees: 0 }), {
    titre: "Le plus pressé est fait.",
    texte: "Il reste 17 chantiers à trier, sans urgence. Ils attendent dans la liste.",
    passees: null,
    reussi: true,
    continuer: null,
    pressent: false,
  });
  assert.equal(texteFin({ reste: 1, decidees: 1, passees: 1 }).texte, "Il reste 1 chantier à trier, sans urgence. Il attend dans la liste.");
  assert.equal(texteFin({ reste: 1, decidees: 1, passees: 1 }).passees, "1 chantier passé : il reviendra au tour de demain.");
  assert.equal(texteFin({ reste: 0, decidees: 1, passees: 2 }).passees, "2 chantiers passés : ils reviendront au tour de demain.");
  assert.equal(texteFin({ reste: 0, passees: 0 }).texte, "Tout est trié pour ce matin.");
  // Les appels d'offres à décider, dits à part comme dans la phrase du matin (jamais « sans urgence ») ; même nombre de chantiers.
  assert.equal(texteFin({ reste: 1248, offres: 7, passees: 0 }).texte, "Il reste 1248 chantiers à trier et 7 appels d'offres à décider. Ils attendent dans la liste.");
  assert.equal(texteFin({ reste: 0, offres: 1, passees: 0 }).texte, "Il reste 1 appel d'offres à décider. Il attend dans la liste.");
});

test("tour : rien de pressé, pas de bouton ; un tour vide le dit", () => {
  assert.equal(texteBoutonTour(0), null);
  assert.equal(texteBoutonTour(1), "1 chantier à décider");
  assert.equal(texteBoutonTour(12), "12 chantiers à décider, le plus pressé d'abord");
  assert.equal(texteFin({ reste: 5, passees: 0, vide: true }).titre, "Rien de pressé aujourd'hui.");
});

test("tour : la carte, la question et les boutons, comme la maquette", () => {
  const ao = offre("onex", "2026-11-18", "2026-11-18T11:00:00Z", 4);
  const e = enquete("ne", "2026-11-18", 4);
  assert.equal(sorteEnClair(ao), "Appel d'offres, GE");
  assert.equal(sorteEnClair(e), "Mise à l'enquête, NE");
  // L'échéance dit de quoi c'est la fin (ergonome, lot 6).
  assert.deepEqual(echeanceCarte(ao, JOUR), { texte: "Offre à rendre demain 12\u00a0h", presse: true });
  assert.deepEqual(echeanceCarte(e, JOUR), { texte: "L'enquête finit demain", presse: true });
  assert.equal(questionDuTour("offre", { choisie: null, cochees: "Chauffage" }), "On prépare l'offre pour Chauffage ?");
  assert.equal(questionDuTour("offre", { choisie: null, cochees: "" }), "On prépare l'offre ?");
  // Toutes les entreprises du groupe cochées d'avance : les mots du message après le geste.
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "Carrelage, Plâtrerie et Chauffage", toutLeGroupe: true }), "On le garde pour tout le groupe ?");
  assert.equal(questionDuTour("offre", { choisie: null, cochees: "", toutLeGroupe: true }), "On prépare l'offre ?");
  assert.equal(questionDuTour("offre", { choisie: "Chauffage", cochees: "" }), "On prépare l'offre pour Chauffage ?");
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "Chauffage et Charpente" }), "On le garde pour Chauffage et Charpente ?");
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "" }), "On le garde ?");
  // « Passer » partout (décision du patron) ; « Plus tard » seulement quand une date existe. Un seul mot par geste (G4).
  assert.deepEqual(boutonsDuTour("offre", true), { oui: "Oui, préparer l'offre", non: "Non, écarter", passer: "Passer", revoir: "Plus tard" });
  assert.deepEqual(boutonsDuTour("chantier", true), { oui: "Oui, le garder", non: "Non, écarter", passer: "Passer", revoir: "Plus tard" });
  assert.deepEqual(boutonsDuTour("chantier", false), { oui: "Oui, le garder", non: "Non, écarter", passer: "Passer", revoir: null });
});

// Le raccord à la base (tour_du_jour) : l'ordre et le choix sont les siens ; l'écran garde son ordre et donne la question.
test("tour : les lignes de la base gardent leur ordre, chacune avec sa sorte de question", () => {
  const lignes = [offre("ao", "2026-11-18", "2026-11-18T11:00:00Z", 2), enquete("ne", "2026-11-18", 5)];
  assert.deepEqual(decisionsDuTour(lignes).map((d) => [d.ligne.cle, d.sorte]), [
    ["ao", "offre"],
    ["ne", "chantier"],
  ]);
});

// La fenêtre de la base part du jour du délai d'offre qu'elle calcule : un délai fixé à minuit compte pour la veille
// (delai_offre_jour, « 24:00 ») ; la carte dit la même chose.
test("tour : un délai d'offre à minuit se dit « avant minuit » le jour que la base retient", () => {
  const minuit = { ...offre("minuit", "2026-11-18", "2026-11-18T23:00:00Z", 4), delaiOffreHeure: "24:00" };
  assert.deepEqual(echeanceCarte(minuit, JOUR), { texte: "Offre à rendre demain avant minuit", presse: true });
  // Le jour d'après n'apparaît jamais : c'est delaiOffreJour (la veille de minuit) qui fait foi, pas l'instant.
  assert.doesNotMatch(echeanceCarte(minuit, JOUR)!.texte, /19/);
});

// « Qui a déposé » : ce que la base rend (deposant, deposant_qualite, migration 20261117420000), avec sa qualité en mots
// simples ; sans déposant (base sans la migration, ou Genève et Vaud pour une enquête), l'architecte, sinon rien.
test("tour : qui a déposé, avec sa qualité ; rien quand la base ne le dit pas", async () => {
  const { deposantEnClair } = await import("./tour");
  assert.equal(deposantEnClair({ deposant: "[Essai] Commune", deposantQualite: "adjudicateur" }), "Adjudicateur : [Essai] Commune");
  assert.equal(deposantEnClair({ deposant: "[Essai] SA", deposantQualite: "maitre_ouvrage" }), "Maître d'ouvrage : [Essai] SA");
  assert.equal(deposantEnClair({ deposant: "[Essai] Dupont", deposantQualite: "requerant" }), "Requérant : [Essai] Dupont");
  assert.equal(deposantEnClair({ deposant: "[Essai] Dupont", deposantQualite: null }), "[Essai] Dupont");
  assert.equal(deposantEnClair({ deposant: null, deposantQualite: null, architecte: " [Essai] Atelier " }), "Architecte : [Essai] Atelier");
  assert.equal(deposantEnClair({ deposant: null, architecte: null }), null);
  // Champ absent (base sans la migration) : rien d'inventé.
  assert.equal(deposantEnClair({}), null);
});

// Relecture du lot 6 : un second appui pendant l'enregistrement ne décide jamais la carte suivante.
test("tour : les appuis sont ignorés un instant après chaque changement de carte ; le bouton du geste dit « Enregistrement… »", async () => {
  const { appuiPermisDansLeTour, PAUSE_ENTRE_CARTES_MS, boutonEnCours } = await import("./tour");
  assert.equal(PAUSE_ENTRE_CARTES_MS, 600);
  assert.equal(appuiPermisDansLeTour(10_000, 10_000), false);
  assert.equal(appuiPermisDansLeTour(10_000, 10_599), false);
  assert.equal(appuiPermisDansLeTour(10_000, 10_600), true);
  assert.equal(boutonEnCours("garde"), "oui");
  assert.equal(boutonEnCours("ecarte"), "non");
  assert.equal(boutonEnCours("plus_tard"), "revoir");
  assert.equal(boutonEnCours(null), null);
});

// Relecture du lot 6 : une relecture manquée au milieu du tour ne fait sauter aucune carte.
test("tour : une carte ne se saute que si la relecture a réussi", async () => {
  const { carteFaite } = await import("./tour");
  // Écrite, réponse arrivée : faite ; écriture en cours : pas encore.
  assert.equal(carteFaite({ ecrite: true, enCours: false, relue: false, encoreADecider: false }), true);
  assert.equal(carteFaite({ ecrite: true, enCours: true, relue: true, encoreADecider: true }), false);
  // Décidée ailleurs, relecture réussie : sautée.
  assert.equal(carteFaite({ ecrite: false, enCours: false, relue: true, encoreADecider: false }), true);
  // Relecture manquée (liste vide) : la carte reste.
  assert.equal(carteFaite({ ecrite: false, enCours: false, relue: false, encoreADecider: false }), false);
  assert.equal(carteFaite({ ecrite: false, enCours: false, relue: true, encoreADecider: true }), false);
});

test("tour : la fin dit ce qui a vraiment été fait, et ce qui presse encore", async () => {
  const { texteFin } = await import("./tour");
  const rien = texteFin({ reste: 5, decidees: 0, passees: 12, presses: 195, aMontrer: 183 });
  assert.deepEqual([rien.titre, rien.reussi, rien.passees], ["Rien n'a été décidé.", false, "12 chantiers passés : ils reviendront au tour de demain."]);
  const partie = texteFin({ reste: 5, decidees: 3, passees: 2, presses: 14, aMontrer: 12 });
  assert.equal(partie.titre, "3 décisions prises sur 5.");
  assert.equal(partie.texte, "14 chantiers ferment encore d'ici après-demain (les 2 passés compris).");
  assert.equal(partie.continuer, "Continuer : 12 chantiers de plus");
  assert.equal(partie.reussi, true);
  // Tout décidé mais il en reste : jamais « Le plus pressé est fait ».
  const reste = texteFin({ reste: 5, decidees: 12, passees: 0, presses: 183, aMontrer: 183 });
  assert.deepEqual([reste.titre, reste.texte, reste.continuer], ["12 décisions prises.", "183 chantiers ferment encore d'ici après-demain.", "Continuer : 12 chantiers de plus"]);
  assert.equal(texteFin({ reste: 5, decidees: 4, passees: 0, presses: 1, aMontrer: 1 }).continuer, "Continuer : 1 chantier de plus");
  // Il en reste, mais seulement des passées du jour : pas de « Continuer ».
  const passees = texteFin({ reste: 5, decidees: 2, passees: 3, presses: 3, aMontrer: 0 });
  assert.deepEqual([passees.texte, passees.continuer], ["3 chantiers ferment encore d'ici après-demain. Vous les avez passés aujourd'hui.", null]);
  // Plus rien de pressé : alors seulement.
  assert.equal(texteFin({ reste: 5, decidees: 4, passees: 0, presses: 0, aMontrer: 0 }).titre, "Le plus pressé est fait.");
});

// La base range un appel d'offres à décider sans date en dernier : sa carte ne dit aucune échéance.
test("tour : un appel d'offres sans date ne dit pas d'échéance", () => {
  const sansDate = { ...offre("sans-date", "2026-11-18", "2026-11-18T11:00:00Z", 3), delaiOffreJour: null, delaiOffre: null, delaiOffreHeure: null };
  assert.equal(echeanceCarte(sansDate, JOUR), null);
});

// Ergonome (lot 6), point 1 : une décision annulée ne compte plus comme prise.
test("tour : le bilan suit ce qui est vraiment décidé (deux écarts annulés : rien n'a été décidé)", async () => {
  const { bilanDuTour, texteFin } = await import("./tour");
  let e = debutTour(["a", "b", "c"]);
  e = apresGeste(e, "a");
  e = apresGeste(e, "b");
  e = passer(e, "c");
  assert.deepEqual(bilanDuTour(e, new Set()), { decidees: 2, passees: 1, clesPassees: ["c"] });
  const bilan = bilanDuTour(e, new Set(["a", "b"]));
  assert.deepEqual(bilan, { decidees: 0, passees: 3, clesPassees: ["c", "a", "b"] });
  assert.equal(texteFin({ reste: 0, decidees: bilan.decidees, passees: bilan.passees }).titre, "Rien n'a été décidé.");
});

// Ergonome (lot 6), point 3 : « Quitter » puis revenir reprend où l'on s'était arrêté.
test("tour : composé sans les passées du jour, douze au plus, et ce qui reste à montrer", async () => {
  const { composerTour, pressesAMontrer } = await import("./tour");
  const lignes = Array.from({ length: 15 }, (_, i) => enquete(`c${String(i).padStart(2, "0")}`, "2026-11-18", 4));
  const passees = new Set(["c00", "c01", "c02"]);
  const t = composerTour(lignes, passees);
  assert.equal(t.length, 12);
  assert.equal(t[0].ligne.cle, "c03");
  assert.equal(composerTour(lignes, new Set())[0].ligne.cle, "c00");
  assert.equal(pressesAMontrer({ total: 195, encore: lignes.map((l) => l.cle), passesDuJour: passees }), 192);
  assert.equal(pressesAMontrer({ total: 2, encore: ["c00", "c01"], passesDuJour: passees }), 0);
});


// Second passage au navigateur (lot 6) : la liste dépliée de la carte groupée dit comment la replier.
test("carte groupée : le nombre, pour qui, deux temps au-delà de vingt, la liste qui se replie", () => {
  const t = texteGroupe(53, { pour: "toutes vos entreprises", montrees: 50 });
  assert.equal(t.nombre, "53");
  assert.equal(t.detail, "chantiers qui ferment d'ici après-demain, notés 2 sur 5 ou moins pour chacune de vos entreprises");
  assert.equal(texteGroupe(124, { pour: "Charpente", montrees: 50 }).detail, "chantiers qui ferment d'ici après-demain, notés 2 sur 5 ou moins pour Charpente");
  assert.equal(t.confirmer, "Confirmer : écarter les 53");
  assert.equal(t.non, "Les laisser dans la liste");
  assert.equal(t.liste, "Voir la liste");
  assert.equal(t.masquer, "Masquer la liste");
  assert.equal(t.autres, "et 3 autres");
  const un = texteGroupe(1, { pour: "Chauffage", montrees: 1 });
  assert.equal(un.confirmer, null);
  assert.equal(un.masquer, "Le masquer");
  assert.equal(un.autres, null);
  assert.equal(texteGroupe(20, { pour: "Chauffage", montrees: 20 }).confirmer, null);
});

test("carte groupée périmée : rien n'est écrit, la carte se relit, sans « rechargez »", () => {
  const p = apresEcartGroupe({ error: "La liste a changé : rechargez.", perimee: true }, "toutes vos entreprises");
  assert.deepEqual(p, { message: null, gestes: [], ecartes: 0, erreur: TEXTE_GROUPE_PERIME, relire: true });
  assert.ok(!TEXTE_GROUPE_PERIME.includes("rechargez"));
  const autre = apresEcartGroupe({ error: "Pas de réseau : rien n'a été écarté. Réessayez.", perimee: false }, "Chauffage");
  assert.equal(autre.erreur, "Pas de réseau : rien n'a été écarté. Réessayez.");
  assert.equal(autre.relire, false);
  const ok = apresEcartGroupe({ n: 53, gestes: ["g1"] }, "toutes vos entreprises");
  assert.equal(ok.message, "53 chantiers écartés pour toutes vos entreprises : notés 2 sur 5 ou moins.");
  assert.equal(ok.ecartes, 53);
});

test("fin : l'écart groupé se dit à part, jamais mêlé aux cartes (« 53 décisions prises sur 65 »)", () => {
  const seul = texteFin({ reste: 5, decidees: 0, passees: 12, presses: 142, aMontrer: 130, malNotesEcartes: 53 });
  assert.equal(seul.titre, "53 chantiers notés 2 sur 5 ou moins écartés.");
  assert.equal(seul.reussi, true);
  assert.equal(seul.continuer, "Continuer : 12 chantiers de plus");
  const avec = texteFin({ reste: 5, decidees: 2, passees: 10, presses: 140, aMontrer: 128, malNotesEcartes: 1 });
  assert.equal(avec.titre, "2 décisions prises sur 12.");
  assert.equal(avec.texte, "1 chantier noté 2 sur 5 ou moins écarté. 140 chantiers ferment encore d'ici après-demain (les 12 passés compris).");
  // Écart groupé annulé : il ne compte plus ; les chantiers sont de nouveau dans la liste.
  const annule = texteFin({ reste: 5, decidees: 0, passees: 12, presses: 142, aMontrer: 130, malNotesEcartes: 0, malNotesLaisses: 53 });
  assert.equal(annule.titre, "Rien n'a été décidé.");
  assert.equal(annule.texte, "142 chantiers ferment encore d'ici après-demain (les 12 passés compris). 53 chantiers notés 2 sur 5 ou moins restent dans la liste.");
  // Le tour n'avait que la carte groupée (tout passé plus tôt), laissée dans la liste : rien de décidé, pas de rond coché.
  const seuleGroupee = texteFin({ reste: 5, decidees: 0, passees: 0, presses: 14, aMontrer: 0, malNotesEcartes: 0, malNotesLaisses: 7 });
  assert.equal(seuleGroupee.titre, "Rien n'a été décidé.");
  assert.equal(seuleGroupee.reussi, false);
  assert.equal(seuleGroupee.texte, "14 chantiers ferment encore d'ici après-demain. Vous les avez passés aujourd'hui. 7 chantiers notés 2 sur 5 ou moins restent dans la liste.");
});

// Relecteur (lot 6), point 1 : une relecture manquée après un geste ne remonte pas l'écran.
test("tour : la clé de l'écran ne change pas quand une relecture manque", async () => {
  const { readFileSync } = await import("node:fs");
  const { cleEcranTour } = await import("./tour");
  assert.equal(cleEcranTour("2026-11-17", null), "2026-11-17:toutes");
  assert.equal(cleEcranTour("2026-11-17", "A"), "2026-11-17:A");
  const page = readFileSync("src/app/(app)/(plein-ecran)/tour/page.tsx", "utf8");
  // Le jour n'est jamais vide (Zurich quand la lecture manque) ; la clé vient de lui et de l'entreprise, rien d'autre.
  assert.match(page, /const jour = tour\?\.jour \?\? todayZurich\(\);/);
  assert.match(page, /key=\{cleEcranTour\(jour, choix\?\.id \?\? null\)\}/);
  assert.doesNotMatch(page, /tour\?\.jour \?\? ""/);
});


// ——— Dernier tour de corrections (relecteur et ergonome 2) ———

test("tour vide parce que tout a été passé aujourd'hui : pas « Rien de pressé », et de quoi les revoir (relecteur, point 2)", async () => {
  const { texteFin } = await import("./tour");
  // 5 bons, tous passés aujourd'hui : le tour se compose vide.
  const tous = texteFin({ reste: 40, passees: 0, presses: 5, aMontrer: 0, vide: true });
  assert.equal(tous.titre, "Vous les avez passés aujourd'hui.");
  assert.equal(tous.texte, "5 chantiers ferment encore d'ici après-demain.");
  assert.equal(tous.pressent, true);
  assert.equal(texteFin({ reste: 40, passees: 0, presses: 1, aMontrer: 0, vide: true }).titre, "Vous l'avez passé aujourd'hui.");
  // Vraiment rien de pressé : la phrase d'avant.
  assert.equal(texteFin({ reste: 40, passees: 0, presses: 0, aMontrer: 0, vide: true }).titre, "Rien de pressé aujourd'hui.");
});

test("carte groupée : la note de l'entreprise choisie, jamais celle d'une autre ; « Toutes » : la meilleure, au mieux (ergonome 2, point 5)", async () => {
  const { noteDansLaGroupee } = await import("./tour");
  const notes = [
    { entreprise: "chauffage", nomCourt: "Chauffage", note: 5 },
    { entreprise: "charpente", nomCourt: "Charpente", note: 1 },
    { entreprise: "carrelage", nomCourt: "Carrelage", note: null },
  ];
  const pourCharpente = noteDansLaGroupee(notes, "charpente");
  assert.deepEqual([pourCharpente?.note.nomCourt, pourCharpente?.note.note, pourCharpente?.auMieux], ["Charpente", 1, false]);
  // Choisie mais sans note : rien (jamais la note d'une autre).
  assert.equal(noteDansLaGroupee(notes, "carrelage"), null);
  const toutes = noteDansLaGroupee([notes[1], { entreprise: "platrerie", nomCourt: "Plâtrerie", note: 2 }], null);
  assert.deepEqual([toutes?.note.nomCourt, toutes?.note.note, toutes?.auMieux], ["Plâtrerie", 2, true]);
  // Une entreprise active mais pas choisie (notes en porte une entrée par entreprise active) ne compte jamais.
  assert.equal(noteDansLaGroupee([{ ...notes[0], choisie: false }, notes[1]], null)?.note.nomCourt, "Charpente");
  assert.equal(noteDansLaGroupee([{ ...notes[0], choisie: false }], "chauffage"), null);
  const seule = noteDansLaGroupee([notes[1]], null);
  assert.deepEqual([seule?.note.note, seule?.auMieux], [1, false]);
});

test("« Oui, le garder » annonce les lettres avant l'appui ; rien pour un appel d'offres (ergonome 2, point 7)", async () => {
  const { lettresAnnoncees, questionDuTour } = await import("./tour");
  assert.equal(lettresAnnoncees("chantier", { choisie: "Charpente", cochees: "" }), "Une lettre se prépare pour Charpente. Rien n'est envoyé.");
  assert.equal(
    lettresAnnoncees("chantier", { choisie: null, cochees: "Chauffage et Charpente" }),
    "Une lettre par entreprise se prépare, pour Chauffage et Charpente. Rien n'est envoyé.",
  );
  assert.equal(
    lettresAnnoncees("chantier", { choisie: null, cochees: "Chauffage, Charpente, Carrelage, Plâtrerie et Uniform", toutLeGroupe: true, nombre: 5 }),
    "Une lettre par entreprise se prépare, pour vos 5 entreprises. Rien n'est envoyé.",
  );
  assert.equal(lettresAnnoncees("chantier", { choisie: null, cochees: "Chauffage" }), "Une lettre se prépare pour Chauffage. Rien n'est envoyé.");
  // Personne de coché : le panneau demande pour qui ; un appel d'offres : « Oui » prépare l'offre, la question le dit.
  assert.equal(lettresAnnoncees("chantier", { choisie: null, cochees: "" }), null);
  assert.equal(lettresAnnoncees("offre", { choisie: "Charpente", cochees: "" }), null);
  // La question dit « vos 5 entreprises » (ergonome 2, section 4).
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "A, B, C, D et E", toutLeGroupe: true, nombre: 5 }), "On le garde pour vos 5 entreprises ?");
});

test("« Passer » un chantier qui ferme aujourd'hui : il ne reviendra pas, le message et la fin le disent (ergonome 2, point 8)", async () => {
  const { fermeAujourdhui, textePasseDuTour, textePassees, texteFin } = await import("./tour");
  const offre = { sorte: "appel_offres" as const, delaiOffreJour: JOUR, delaiOffreHeure: "16:00", finEnquete: null };
  assert.equal(fermeAujourdhui(offre, JOUR), true);
  assert.equal(textePasseDuTour(offre, "Chêne-Bougeries", JOUR), "Chêne-Bougeries passé. Il ferme aujourd'hui à 16\u00a0h : il ne reviendra pas.");
  assert.equal(textePasseDuTour({ ...offre, delaiOffreHeure: null }, "Onex", JOUR), "Onex passé. Il ferme aujourd'hui : il ne reviendra pas.");
  const enquete = { sorte: "enquete" as const, delaiOffreJour: null, delaiOffreHeure: null, finEnquete: JOUR };
  assert.equal(textePasseDuTour(enquete, "Borex", JOUR), "Borex passé. L'enquête finit aujourd'hui : il ne reviendra pas.");
  const demain = { ...offre, delaiOffreJour: "2026-11-18" };
  assert.equal(fermeAujourdhui(demain, JOUR), false);
  assert.equal(textePasseDuTour(demain, "Morges", JOUR), "Morges passé : il reviendra au tour de demain.");
  // À la fin, les passées qui ne reviendront pas sont dites à part.
  assert.equal(textePassees(3, 0), "3 chantiers passés : ils reviendront au tour de demain.");
  assert.equal(textePassees(3, 1), "3 chantiers passés : 2 reviendront au tour de demain, 1 ferme aujourd'hui et ne reviendra pas.");
  assert.equal(textePassees(2, 2), "2 chantiers passés : ils ferment aujourd'hui, ils ne reviendront pas.");
  assert.equal(textePassees(1, 1), "1 chantier passé : il ferme aujourd'hui, il ne reviendra pas.");
  assert.equal(textePassees(0, 0), null);
  assert.equal(texteFin({ reste: 0, decidees: 2, passees: 2, passeesSansRetour: 1, presses: 0 }).passees, "2 chantiers passés : 1 reviendra au tour de demain, 1 ferme aujourd'hui et ne reviendra pas.");
});

test("« Annuler » l'écart groupé le dit, avec les nombres de la base (ergonome 2, point 9 ; base 20261117500000)", async () => {
  const { messageAnnulationGroupe, refusAnnulation } = await import("./tour");
  const r = (gestesAnnules: number, gestesDeja: number, deja = 0, n = 10) => ({ n, gestesAnnules, gestesDeja, deja });
  assert.equal(messageAnnulationGroupe(124, r(5, 0)), "Écart annulé : les 124 chantiers sont de nouveau à trier.");
  assert.equal(messageAnnulationGroupe(1, r(1, 0, 0, 1)), "Écart annulé : le chantier est de nouveau à trier.");
  assert.equal(messageAnnulationGroupe(124, r(4, 1)), "4 écarts annulés, 1 l'était déjà.");
  assert.equal(messageAnnulationGroupe(124, r(3, 2)), "3 écarts annulés, 2 l'étaient déjà.");
  assert.equal(messageAnnulationGroupe(124, r(5, 0, 2)), "Écart annulé, sauf 2 décisions reprises depuis : elles restent telles quelles.");
  assert.equal(messageAnnulationGroupe(124, r(5, 0, 1)), "Écart annulé, sauf 1 décision reprise depuis : elle reste telle quelle.");
  // Un écart déjà défait ailleurs et des décisions reprises depuis : les deux se disent (relecteur).
  assert.equal(messageAnnulationGroupe(124, r(4, 1, 2)), "4 écarts annulés, 1 l'était déjà. Sauf 2 décisions reprises depuis : elles restent telles quelles.");
  assert.equal(messageAnnulationGroupe(124, r(1, 1, 1)), "1 écart annulé, 1 l'était déjà. Sauf 1 décision reprise depuis : elle reste telle quelle.");
  assert.equal(messageAnnulationGroupe(124, r(0, 2, 0, 0)), "Rien à annuler : ces écarts l'étaient déjà.");
  // Un autre refus : la phrase de la base telle quelle (le message dit déjà « Annulation impossible : »).
  assert.equal(refusAnnulation("Annulation impossible : une offre a été déposée depuis."), "une offre a été déposée depuis.");
});

test("tour : les petites choses de l'ergonome (reprise, commune, barre, raison)", async () => {
  const { texteReprise, communeEnClair, raisonAMontrer } = await import("./tour");
  assert.equal(texteReprise({ cles: Array.from({ length: 12 }, (_, i) => `c${i}`), position: 3, decidees: [], passees: [] }), "Vous reprenez à la carte 4 sur 12.");
  assert.equal(texteReprise({ cles: ["a", "b"], position: 0, decidees: [], passees: [] }), null);
  // Les majuscules à l'affichage seulement : « Le vaud » → « Le Vaud ».
  assert.equal(communeEnClair("Le vaud"), "Le Vaud");
  assert.equal(communeEnClair("Chêne-bougeries"), "Chêne-Bougeries");
  assert.equal(communeEnClair("Romanel-sur-lausanne"), "Romanel-sur-Lausanne");
  assert.equal(communeEnClair("Corcelles-près-Payerne"), "Corcelles-près-Payerne");
  assert.equal(communeEnClair("Vuisternens-devant-Romont"), "Vuisternens-devant-Romont");
  assert.equal(communeEnClair("La Chaux-de-Fonds"), "La Chaux-de-Fonds");
  assert.equal(communeEnClair("Val-d'illiez"), "Val-d'Illiez");
  assert.equal(communeEnClair("  "), null);
  // La raison qui répète l'objet ne se montre pas ; une vraie raison, si.
  assert.equal(raisonAMontrer("Construction d'une villa individuelle à Borex", "Construction d'une villa individuelle"), null);
  assert.equal(raisonAMontrer("Chauffage par pompe à chaleur prévu", "Construction d'une villa individuelle"), "Chauffage par pompe à chaleur prévu");
});

test("une carte notée 2 ou moins hors de la carte groupée dit pourquoi elle est là, pour l'entreprise de la lettre", async () => {
  const { pourquoiIciMalNote } = await import("./tour");
  const charpente = { entreprise: "charpente", nomCourt: "Charpente", note: 1 };
  const chauffage = { entreprise: "chauffage", nomCourt: "Chauffage", note: 2 };
  const partie = (...pour: string[]) => ({ lettreAPuPartir: true, lettresAPuPartirPour: pour });
  assert.equal(pourquoiIciMalNote([charpente], partie("charpente")), "Noté 1 sur 5 pour Charpente : il est là parce que sa lettre a peut-être déjà été envoyée.");
  // « Toutes » : l'entreprise nommée est celle de la lettre, pas la mieux notée.
  assert.equal(pourquoiIciMalNote([chauffage, charpente], partie("charpente")), "Noté 1 sur 5 pour Charpente : il est là parce que sa lettre a peut-être déjà été envoyée.");
  assert.equal(
    pourquoiIciMalNote([charpente, chauffage], partie("charpente", "chauffage")),
    "Noté 2 sur 5 pour Chauffage et 1 pour Charpente : il est là parce que leurs lettres ont peut-être déjà été envoyées.",
  );
  // La lettre d'une entreprise qui n'est pas sur la carte : personne n'est nommé à tort.
  assert.equal(pourquoiIciMalNote([charpente], partie("autre")), "Noté 1 sur 5 pour Charpente : il est là parce qu'une lettre a peut-être déjà été envoyée.");
  // Sans lettre partie, bien notée ou pas encore notée : pas de phrase.
  assert.equal(pourquoiIciMalNote([charpente], { lettreAPuPartir: false, lettresAPuPartirPour: [] }), null);
  assert.equal(pourquoiIciMalNote([charpente], {}), null);
  assert.equal(pourquoiIciMalNote([{ ...charpente, note: 4 }], partie("charpente")), null);
  assert.equal(pourquoiIciMalNote([charpente, { entreprise: "carrelage", nomCourt: "Carrelage", note: null }], partie("charpente")), null);
});

test("l'accueil : « Reprendre le tour (4 sur 12) » quand un tour est commencé (ergonome 2, N6)", async () => {
  const { texteBoutonReprise } = await import("./tour");
  const cles = Array.from({ length: 12 }, (_, i) => `c${i}`);
  assert.equal(texteBoutonReprise({ cles, position: 3, decidees: [], passees: [] }), "Reprendre le tour (4 sur 12)");
  assert.equal(texteBoutonReprise({ cles, position: 0, decidees: [], passees: [] }), null);
  assert.equal(texteBoutonReprise(null), null);
});

// Dernier passage à l'écran : le message de reprise cachait quelques secondes la ligne des lettres. Il est dit sous la barre.
test("la reprise se dit sous la barre, tant que la carte reprise est montrée", async () => {
  const { annonceDeReprise } = await import("./tour");
  const reprise = { texte: "Vous reprenez à la carte 4 sur 12.", cle: "c3" };
  assert.equal(annonceDeReprise(reprise, "c3"), "Vous reprenez à la carte 4 sur 12.");
  // Le premier geste fait passer à la suivante : la ligne s'en va.
  assert.equal(annonceDeReprise(reprise, "c4"), null);
  assert.equal(annonceDeReprise(null, "c3"), null);
  const { readFileSync } = await import("node:fs");
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/tour/ecran-tour.tsx", "utf8");
  assert.ok(!/montrer\(reprise/.test(ecran), "plus de message flottant pour la reprise");
  assert.match(ecran, /annonce=\{annonceDeReprise\(reprise, cle\)\}/);
});
