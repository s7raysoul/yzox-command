import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntrepriseConcernee, LigneChantier, Liste } from "./rail";
import { resteADecider } from "@/app/(app)/_decisions/regle";
import {
  apresGeste,
  boutonsDuTour,
  choisirLeTour,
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

const tous = () => true;

test("tour : l'échéance la plus proche d'abord, puis la meilleure note ; rien qui ne presse pas", () => {
  const lignes = [
    enquete("vendredi-5", "2026-11-20", 5),
    enquete("demain-3", "2026-11-18", 3),
    enquete("demain-5", "2026-11-18", 5),
    offre("ao-demain-midi", "2026-11-18", "2026-11-18T11:00:00Z", 2),
    enquete("dans-un-mois", "2026-12-17", 5),
    enquete("sans-fin", "", 5, { finEnquete: null }),
    enquete("passee", "2026-11-10", 5),
  ];
  const t = choisirLeTour(lignes, { jour: JOUR, decidable: tous });
  // L'appel d'offres ferme demain à midi, avant la fin de la journée de fin d'enquête ; à échéance égale, la note.
  assert.deepEqual(t.map((d) => d.ligne.cle), ["ao-demain-midi", "demain-5", "demain-3", "vendredi-5"]);
  assert.deepEqual(t.map((d) => d.sorte), ["offre", "chantier", "chantier", "chantier"]);
});

test("tour : douze au plus, sans note en dernier, et seulement les listes à trier ou à décider", () => {
  const lignes = Array.from({ length: 15 }, (_, i) => enquete(`e${String(i).padStart(2, "0")}`, "2026-11-19", i % 2 ? null : 4));
  const t = choisirLeTour([...lignes, ligne("garde", ["garde"], { finEnquete: "2026-11-18" })], { jour: JOUR, decidable: tous });
  assert.equal(t.length, 12);
  assert.equal(t.some((d) => d.ligne.cle === "garde"), false);
  // Les notés d'abord (8 notés 4), puis les sans note.
  assert.deepEqual(t.slice(0, 8).map((d) => d.ligne.noteTri), [4, 4, 4, 4, 4, 4, 4, 4]);
  assert.equal(t[8].ligne.noteTri, null);
});

test("tour : la règle des ✕ ✓ (resteADecider) : « Toutes » ne remontre pas ce que toutes ont décidé ; une entreprise choisie", () => {
  const decision = (entreprise: string) =>
    ({ entreprise, decision: "ecarter", cochees: [], jusquAu: null, auPermis: false, decideLe: "2026-11-16T08:00:00Z", geste: null, motif: null, precision: null, revenu: false }) as LigneChantier["decisions"][number];
  const aSeule = enquete("a-decide", "2026-11-18", 5, { decisions: [decision("A")] });
  const lesDeux = enquete("tout-decide", "2026-11-18", 5, { decisions: [decision("A"), decision("B")] });
  const libre = enquete("libre", "2026-11-19", 4);
  const connues = new Set(["A", "B"]);
  // « Toutes » : un avis reste à décider tant qu'une entreprise n'a pas décidé (lot 13).
  const toutes = choisirLeTour([aSeule, lesDeux, libre], { jour: JOUR, decidable: (l) => resteADecider(l, connues, null) });
  assert.deepEqual(toutes.map((d) => d.ligne.cle), ["a-decide", "libre"]);
  // Une entreprise choisie : la liste lue pour elle (la base ne rend que ses avis à trier) ; une entreprise inconnue de l'écran
  // (inactive) n'a rien à décider.
  const pourB = choisirLeTour([aSeule, libre], { jour: JOUR, decidable: (l) => resteADecider(l, connues, "B") });
  assert.deepEqual(pourB.map((d) => d.ligne.cle), ["a-decide", "libre"]);
  assert.equal(choisirLeTour([libre], { jour: JOUR, decidable: (l) => resteADecider(l, connues, "C") }).length, 0);
});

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
  });
  assert.equal(texteFin({ reste: 1, passees: 1 }).texte, "Il reste 1 chantier à trier, sans urgence. Il attend dans la liste.");
  assert.equal(texteFin({ reste: 1, passees: 1 }).passees, "Vous en avez passé 1 : elle reviendra au prochain tour.");
  assert.equal(texteFin({ reste: 0, passees: 2 }).passees, "Vous en avez passé 2 : elles reviendront au prochain tour.");
  assert.equal(texteFin({ reste: 0, passees: 0 }).texte, "Tout est trié pour ce matin.");
});

test("tour : rien de pressé, pas de bouton ; un tour vide le dit", () => {
  assert.equal(choisirLeTour([enquete("loin", "2026-12-30", 5)], { jour: JOUR, decidable: tous }).length, 0);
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
  assert.equal(questionDuTour("offre", { choisie: null, cochees: "Chauffage" }), "On prépare l'offre ?");
  assert.equal(questionDuTour("offre", { choisie: "Chauffage", cochees: "" }), "On prépare l'offre pour Chauffage ?");
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "Chauffage et Charpente" }), "On le garde pour Chauffage et Charpente ?");
  assert.equal(questionDuTour("chantier", { choisie: null, cochees: "" }), "On le garde ?");
  assert.deepEqual(boutonsDuTour("offre", true), { oui: "Oui, préparer l'offre", non: "Pas pour nous", troisieme: { texte: "Passer", geste: "passer" } });
  assert.deepEqual(boutonsDuTour("chantier", true).troisieme, { texte: "Plus tard", geste: "plus_tard" });
  // Aucune date de report possible : « Passer », qui n'écrit rien.
  assert.deepEqual(boutonsDuTour("chantier", false).troisieme, { texte: "Passer", geste: "passer" });
});
