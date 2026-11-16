import assert from "node:assert/strict";
import { test } from "node:test";
import type { LigneChantier } from "@/chantiers/rail";
import { entreprisesParNote, proposeesPourGarder, raisonDe } from "./raison";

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
  const l = { notes: [note("a", 3), note("b", 5), note("c", 4), note("d", 4)] };
  assert.deepEqual(proposeesPourGarder(l, new Set(["a", "b", "c"])), ["b", "c"], "seulement des entreprises connues");
  assert.deepEqual(proposeesPourGarder({ notes: [note("a", 3)] }, new Set(["a"])), [], "aucune notée 4 ou 5 : rien n'est coché");
  assert.deepEqual(entreprisesParNote([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "x" }], l).map((e) => e.id), ["b", "c", "a", "x"]);
});
