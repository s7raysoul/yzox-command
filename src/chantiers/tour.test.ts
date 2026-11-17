import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntrepriseConcernee, LigneChantier, Liste } from "./rail";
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
  texteFin,
  traits,
} from "./tour";

// « Faire le tour » (lot 6) : données simulées seulement (« [Essai] »), aucun chantier réel.
const JOUR = "2026-11-17";

const entreprise = (id: string, extra: Partial<EntrepriseConcernee> = {}): EntrepriseConcernee =>
  ({ id, score: 3, pertinence: null, active: true, cochee: true, objet: false, nonCochee: null, ...extra }) as EntrepriseConcernee;

function ligne(cle: string, listes: Liste[], extra: Partial<LigneChantier> = {}): LigneChantier {
  return {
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

const enquete = (cle: string, fin: string, note: number | null, extra: Partial<LigneChantier> = {}) => ligne(cle, ["nouveau", "a_trier"], { finEnquete: fin, noteTri: note, ...extra });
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
  assert.deepEqual(traits(e), ["fait", "fait", "courant"]);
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
  assert.deepEqual(texteFin({ reste: 17, passees: 0 }), {
    titre: "Le plus pressé est fait.",
    texte: "Il reste 17 chantiers à trier, sans urgence. Ils attendent dans la liste.",
    passees: null,
    reussi: true,
  });
  assert.equal(texteFin({ reste: 1, passees: 1 }).texte, "Il reste 1 chantier à trier, sans urgence. Il attend dans la liste.");
  assert.equal(texteFin({ reste: 1, passees: 1 }).passees, "Vous en avez passé 1 : elle reviendra au prochain tour.");
  assert.equal(texteFin({ reste: 0, passees: 2 }).passees, "Vous en avez passé 2 : elles reviendront au prochain tour.");
  assert.equal(texteFin({ reste: 0, passees: 0 }).texte, "Tout est trié pour ce matin.");
  // Les appels d'offres à décider, dits à part comme dans la phrase du matin (jamais « sans urgence ») ; même nombre de chantiers.
  assert.equal(texteFin({ reste: 1248, offres: 7, passees: 0 }).texte, "Il reste 1248 chantiers à trier et 7 appels d'offres à décider. Ils attendent dans la liste.");
  assert.equal(texteFin({ reste: 0, offres: 1, passees: 0 }).texte, "Il reste 1 appel d'offres à décider. Il attend dans la liste.");
});

test("tour : rien de pressé, pas de bouton ; un tour vide le dit", () => {
  assert.equal(texteBoutonTour(0), null);
  assert.equal(texteBoutonTour(1), "1 décision pressée");
  assert.equal(texteBoutonTour(12), "12 décisions, la plus pressée d'abord");
  assert.equal(texteFin({ reste: 5, passees: 0, vide: true }).titre, "Rien de pressé aujourd'hui.");
});

test("tour : la carte, la question et les boutons, comme la maquette", () => {
  const ao = offre("onex", "2026-11-18", "2026-11-18T11:00:00Z", 4);
  const e = enquete("ne", "2026-11-18", 4);
  assert.equal(sorteEnClair(ao), "Appel d'offres, GE");
  assert.equal(sorteEnClair(e), "Mise à l'enquête, NE");
  assert.deepEqual(echeanceCarte(ao, JOUR), { texte: "Demain 12 h", presse: true });
  assert.deepEqual(echeanceCarte(e, JOUR), { texte: "Fin demain", presse: true });
  assert.equal(questionDuTour("offre", { choisie: null, cochees: "Chauffage" }), "On prépare l'offre pour Chauffage ?");
  assert.equal(questionDuTour("offre", { choisie: null, cochees: "" }), "On prépare l'offre ?");
  // Toutes les entreprises du groupe cochées d'avance : les mots du message après le geste.
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "Carrelage, Plâtrerie et Chauffage", toutLeGroupe: true }), "On le garde pour tout le groupe ?");
  assert.equal(questionDuTour("offre", { choisie: null, cochees: "", toutLeGroupe: true }), "On prépare l'offre ?");
  assert.equal(questionDuTour("offre", { choisie: "Chauffage", cochees: "" }), "On prépare l'offre pour Chauffage ?");
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "Chauffage et Charpente" }), "On le garde pour Chauffage et Charpente ?");
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "" }), "On le garde ?");
  assert.deepEqual(boutonsDuTour("offre", true), { oui: "Oui, préparer l'offre", non: "Pas pour nous", troisieme: { texte: "Passer", geste: "passer" } });
  assert.deepEqual(boutonsDuTour("chantier", true).troisieme, { texte: "Plus tard", geste: "plus_tard" });
  // Aucune date de report possible : « Passer », qui n'écrit rien.
  assert.deepEqual(boutonsDuTour("chantier", false).troisieme, { texte: "Passer", geste: "passer" });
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
  assert.deepEqual(echeanceCarte(minuit, JOUR), { texte: "Demain avant minuit", presse: true });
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
  assert.equal(boutonEnCours("plus_tard"), "troisieme");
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

test("tour : la fin dit ce qui a vraiment été fait", async () => {
  const { texteFin } = await import("./tour");
  const rien = texteFin({ reste: 5, decidees: 0, passees: 12 });
  assert.deepEqual([rien.titre, rien.texte, rien.passees, rien.reussi], ["Rien n'a été décidé.", "Les 12 décisions reviendront au prochain tour.", null, false]);
  assert.equal(texteFin({ reste: 5, decidees: 0, passees: 1 }).texte, "La décision reviendra au prochain tour.");
  const partie = texteFin({ reste: 5, decidees: 3, passees: 2 });
  assert.equal(partie.titre, "3 décisions prises sur 5.");
  assert.equal(partie.reussi, true);
  assert.equal(partie.passees, "Vous en avez passé 2 : elles reviendront au prochain tour.");
  assert.equal(texteFin({ reste: 5, decidees: 1, passees: 1 }).titre, "1 décision prise sur 2.");
  assert.equal(texteFin({ reste: 5, decidees: 4, passees: 0 }).titre, "Le plus pressé est fait.");
});

// La base range un appel d'offres à décider sans date en dernier : sa carte ne dit aucune échéance.
test("tour : un appel d'offres sans date ne dit pas d'échéance", () => {
  const sansDate = { ...offre("sans-date", "2026-11-18", "2026-11-18T11:00:00Z", 3), delaiOffreJour: null, delaiOffre: null, delaiOffreHeure: null };
  assert.equal(echeanceCarte(sansDate, JOUR), null);
});
