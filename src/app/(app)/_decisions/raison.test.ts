import assert from "node:assert/strict";
import { test } from "node:test";
import type { LigneChantier } from "@/chantiers/rail";
import { entreprisesParNote, notesADecider, proposeesPourGarder, raisonDe } from "./raison";

// « Changer » : ce qu'il dit d'une entreprise ; jamais « Déjà contacté par elle » à côté d'un envoi non confirmé (A3).

const ligne = {
  projectId: "p1",
  entreprisesChantier: [{ id: "c1", score: 3, pertinence: "tres_pertinent", active: true, cochee: false, objet: true, nonCochee: "deja_envoye" }],
} as unknown as Pick<LigneChantier, "projectId" | "entreprisesChantier">;

test("« Changer » : une offre seulement réservée se dit « Envoi en cours… » ou « Envoi non confirmé », jamais « Déjà contacté » (A3)", () => {
  assert.deepEqual(raisonDe(ligne, "c1"), { texte: "Déjà contacté par elle", bloquee: true });
  assert.deepEqual(raisonDe(ligne, "c1", { "p1:c1": "en_cours" }), { texte: "Envoi en cours…", bloquee: true });
  assert.deepEqual(raisonDe(ligne, "c1", { "p1:c1": "non_confirme" }), { texte: "Envoi non confirmé : vérifiez la copie dans votre boîte", bloquee: true });
  assert.deepEqual(raisonDe(ligne, "c1", { "p2:c1": "non_confirme" }), { texte: "Déjà contacté par elle", bloquee: true }, "l'envoi d'un autre chantier ne compte pas");
});

const note = (entreprise: string, n: number | null, raison: string | null = null) => ({ entreprise, nomCourt: entreprise, note: n, raison, horsZone: false, horsChoix: false, choisie: false });

test("lot 13 : chaque entreprise dit sa note et sa raison, même absente de l'ancien tri du chantier", () => {
  const avecNotes = { ...ligne, notes: [note("c1", 5, "Lot 248 : c'est votre métier."), note("c2", 1, "Appel d'offres pour un autre lot."), note("c3", null)] };
  assert.deepEqual(raisonDe(avecNotes, "c2"), { texte: "Note 1/5 : Appel d'offres pour un autre lot.", bloquee: false });
  assert.deepEqual(raisonDe(avecNotes, "c3"), { texte: "Pas encore notée", bloquee: false });
  assert.deepEqual(raisonDe(avecNotes, "c9"), { texte: undefined, bloquee: false });
});

test("« Garder » avec toutes les entreprises : celles notées 4 ou 5 cochées d'avance, les mieux notées en tête", () => {
  const l = { entreprisesChantier: [], notes: [note("a", 3), note("b", 5), note("c", 4), note("d", 4)] };
  assert.deepEqual(proposeesPourGarder(l, new Set(["a", "b", "c"])), ["b", "c"], "seulement des entreprises connues");
  assert.deepEqual(proposeesPourGarder({ entreprisesChantier: [], notes: [note("a", 3)] }, new Set(["a"])), [], "aucune notée 4 ou 5 : rien n'est coché");
  assert.deepEqual(entreprisesParNote([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "x" }], l).map((e) => e.id), ["b", "c", "a", "x"]);
});

// Décision partielle (la base locale n'en a pas) : Carrelage a écarté un avis noté 5 pour elle, Chauffage l'a reporté ; le
// chantier reste dans Nouveau pour Plâtrerie et Menuiserie.
const decision = (entreprise: string | null, d: "garder" | "ecarter" | "plus_tard", plus: Partial<{ cochees: string[]; jusquAu: string; auPermis: boolean; revenu: boolean }> = {}) => ({
  entreprise,
  decision: d,
  cochees: plus.cochees ?? [],
  jusquAu: plus.jusquAu ?? null,
  auPermis: plus.auPermis ?? false,
  decideLe: "2026-11-12T09:30:00Z",
  geste: null,
  revenu: plus.revenu ?? false,
  motif: null,
  precision: null,
});
const partielle = {
  projectId: "p1",
  entreprisesChantier: [],
  notes: [note("carrelage", 5, "Lot 281.6 Carrelages."), note("chauffage", 4), note("platrerie", 4), note("menuiserie", 2)],
  decisions: [decision("carrelage", "ecarter"), decision("chauffage", "plus_tard", { jusquAu: "2099-12-03" })],
};
const TOUTES = new Set(["carrelage", "chauffage", "platrerie", "menuiserie"]);

test("lot 13 : « Garder » en « Toutes » ne recoche jamais une entreprise qui a écarté ou reporté ; le panneau dit sa décision", () => {
  assert.deepEqual(proposeesPourGarder(partielle, TOUTES), ["platrerie"]);
  assert.deepEqual(raisonDe(partielle, "carrelage"), { texte: "Écartée le 12 novembre · note 5/5", bloquee: true, decidee: true });
  assert.deepEqual(raisonDe(partielle, "chauffage"), { texte: "Plus tard, jusqu'au 3 décembre · note 4/5", bloquee: true, decidee: true });
  assert.equal(raisonDe(partielle, "platrerie").bloquee, false);
  // Le résumé de la ligne ne compte que celles encore à décider (comme note_tri).
  assert.deepEqual(notesADecider(partielle).map((n) => n.entreprise), ["platrerie", "menuiserie"]);
});

test("lot 13 : la ligne pour tout le chantier vaut pour toutes si elle écarte, seulement pour ses cochées si elle garde", () => {
  const ecarteTout = { ...partielle, decisions: [decision(null, "ecarter")] };
  assert.deepEqual(proposeesPourGarder(ecarteTout, TOUTES), []);
  const gardePourDeux = { ...partielle, decisions: [decision(null, "garder", { cochees: ["carrelage", "chauffage"] })] };
  assert.deepEqual(proposeesPourGarder(gardePourDeux, TOUTES), ["platrerie"]);
  assert.match(raisonDe(gardePourDeux, "carrelage").texte ?? "", /^Gardée le 12 novembre/);
  const auPermis = { ...partielle, decisions: [decision("platrerie", "plus_tard", { auPermis: true })] };
  assert.match(raisonDe(auPermis, "platrerie").texte ?? "", /^Plus tard, jusqu'au permis/);
});

test("hors de sa zone ou de ses choix : dit sobrement après la note", () => {
  const hors = { ...ligne, notes: [{ ...note("c2", 4, "Probable."), horsZone: true, horsChoix: true }] };
  assert.equal(raisonDe(hors, "c2").texte, "Note 4/5 : Probable. (hors de sa zone, hors de ses choix)");
});

test("« plus tard » revenu (drapeau de la base) : plus une décision, l'entreprise se coche et se résume de nouveau", () => {
  const revenu = { ...partielle, decisions: [decision("carrelage", "ecarter"), decision("chauffage", "plus_tard", { jusquAu: "2026-11-10", revenu: true })] };
  assert.deepEqual(proposeesPourGarder(revenu, TOUTES), ["chauffage", "platrerie"]);
  assert.equal(raisonDe(revenu, "chauffage").bloquee, false);
  assert.deepEqual(notesADecider(revenu).map((n) => n.entreprise), ["chauffage", "platrerie", "menuiserie"]);
  // Pour tout le chantier aussi : un report revenu ne vaut plus pour personne.
  const toutRevenu = { ...partielle, decisions: [decision(null, "plus_tard", { revenu: true })] };
  assert.deepEqual(proposeesPourGarder(toutRevenu, TOUTES), ["carrelage", "chauffage", "platrerie"]);
});

test("le drapeau revenu de la base fait seul foi : sans lui, un report reste une décision (jamais deviné à l'écran)", async () => {
  const { decisionEnPlace } = await import("./decision-entreprise");
  assert.equal(decisionEnPlace({ revenu: true }), false);
  assert.equal(decisionEnPlace({ revenu: false }), true);
  assert.equal(decisionEnPlace({}), true);
});

test("page d'un chantier en « Toutes » : la décision vient de decisions[] (revenu compris), jamais « pas trié » si une seule a décidé", async () => {
  const { decisionDuChantier, decisionsParEntreprise } = await import("./decision-entreprise");
  const ecarte = { decisions: [{ ...decision("carrelage", "ecarter"), motif: "pas_notre_metier", precision: "loin" }] };
  assert.deepEqual(decisionDuChantier(ecarte), {
    decision: "ecarter",
    reason: "pas_notre_metier",
    note: "loin",
    snooze_until: null,
    snooze_until_permit: false,
    decided_at: "2026-11-12T09:30:00Z",
    company_ids: ["carrelage"],
  });
  assert.deepEqual(decisionsParEntreprise(ecarte), [{ entreprise: "carrelage", cochees: [], texte: "Écartée le 12 novembre" }]);
  // Un ancien « garder » pour tout le chantier qui ne retenait que des cochées : elles sont nommées, pas « tout le groupe ».
  assert.deepEqual(decisionsParEntreprise({ decisions: [decision(null, "garder", { cochees: ["carrelage", "chauffage"] })] })[0].cochees, ["carrelage", "chauffage"]);
  // Gardé dès qu'une entreprise garde, pour celles qui gardent.
  const mixte = { decisions: [decision("carrelage", "ecarter"), decision("chauffage", "garder"), decision("platrerie", "garder")] };
  assert.deepEqual(decisionDuChantier(mixte)?.company_ids, ["chauffage", "platrerie"]);
  assert.equal(decisionDuChantier(mixte)?.decision, "garder");
  // Un report revenu ne compte plus : rien de décidé.
  assert.equal(decisionDuChantier({ decisions: [decision("chauffage", "plus_tard", { jusquAu: "2026-11-14", revenu: true })] }), null);
  assert.equal(decisionDuChantier(null), null);
});

test("« Toutes » : les entreprises qui ont déjà décidé se disent sobrement sur la ligne (« Carrelage : écarté »)", async () => {
  const { deciseesEnClair } = await import("./decision-entreprise");
  assert.equal(deciseesEnClair(partielle), "carrelage : écarté · chauffage : reporté");
  assert.equal(deciseesEnClair({ ...partielle, decisions: [] }), null);
});

test("« Carnet de commandes plein » : le libellé du panneau et celui de la page, la valeur gardée en base ne change pas", async () => {
  const { RAISONS_ECART } = await import("@/chantiers/chantiers");
  const { readFileSync } = await import("node:fs");
  assert.equal(RAISONS_ECART.carnet_plein, "Carnet de commandes plein");
  // Le panneau « Écarter » : le même libellé, sur la même valeur carnet_plein (celle que la base accepte).
  assert.match(readFileSync("src/app/(app)/_decisions/decisions.tsx", "utf8"), /\{ value: "carnet_plein", label: "Carnet de commandes plein" \}/);
  assert.doesNotMatch(readFileSync("src/chantiers/chantiers.ts", "utf8") + readFileSync("src/app/(app)/_decisions/decisions.tsx", "utf8"), /"Carnet plein"/);
});

test("qui contacter : un chantier gardé pour une entreprise et écarté pour une autre a déjà eu sa recherche, vu de « Toutes » comme de l'autre", async () => {
  const { gardePourAuMoinsUne } = await import("./decision-entreprise");
  // « Toutes » : decisionDuChantier rend « garder » dès qu'une entreprise garde (la phrase dit « Personne à joindre pour l'instant »).
  const lignes = [
    { decision: "garder", company_id: "chauffage" },
    { decision: "ecarter", company_id: "platrerie" },
  ];
  assert.equal(gardePourAuMoinsUne(lignes), true);
  assert.equal(gardePourAuMoinsUne([{ decision: "ecarter" }, { decision: "plus_tard" }]), false, "écarté partout : on n'a pas encore cherché");
  assert.equal(gardePourAuMoinsUne([]), false);
  assert.equal(gardePourAuMoinsUne(null), false);
  // La page : vue de l'entreprise qui a écarté, la phrase ne promet plus « quand vous le garderez ».
  const { readFileSync } = await import("node:fs");
  const page = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/page.tsx", "utf8");
  assert.match(page, /garde=\{decisionVue\?\.decision === "garder" \|\| fiche\.gardePourUneEntreprise === true\}/);
  const lectures = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lectures.ts", "utf8");
  assert.match(lectures, /const gardePourUne = gardePourAuMoinsUne\(data\);/);
});
