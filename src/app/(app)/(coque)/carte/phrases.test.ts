import assert from "node:assert/strict";
import { test } from "node:test";
import { phraseCarte, phraseFiltres } from "./phrases";

// Carte (lot 7a) : la phrase du haut compte les points posés sur la carte, rien d'autre.

test("la phrase du haut", () => {
  assert.equal(phraseCarte(0, 30, false), "Aucun chantier publié ces 30 derniers jours n'a de position sur la carte.");
  assert.equal(phraseCarte(1, 7, false), "1 chantier sur la carte, publiés ces 7 derniers jours.");
  assert.equal(phraseCarte(48, 90, true), "48 chantiers sur la carte (ceux « peut-être pour vous » compris), publiés ces 90 derniers jours.");
});

test("la phrase des filtres au téléphone", () => {
  assert.equal(phraseFiltres(undefined, undefined, 30), "Tous les chantiers, 30 jours");
  assert.equal(phraseFiltres("Appels d'offres", "Vaud", 7), "Appels d'offres, Vaud, 7 jours");
});
