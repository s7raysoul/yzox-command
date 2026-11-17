import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAmount } from "@/estimates/numbers";
import { nomDuClient, prixEcrit, titreDuDevis, uniteDuClient } from "./ecriture";

test("faute 1 : « m2 » s'écrit « m² » chez le client, les autres unités restent", () => {
  assert.equal(uniteDuClient("m2"), "m²");
  assert.equal(uniteDuClient(" M2 "), "m²");
  assert.equal(uniteDuClient("m²"), "m²");
  assert.equal(uniteDuClient("m"), "m");
  assert.equal(uniteDuClient("m3"), "m³");
  assert.equal(uniteDuClient("M3"), "m³");
  assert.equal(uniteDuClient("pce"), "pce");
  assert.equal(uniteDuClient(null), "");
});

test("faute 2 : un prix s'écrit avec ses deux décimales chez le client (« 17.10 », jamais « 17.1 »)", () => {
  assert.equal(formatAmount(17.1), "17.10");
  assert.equal(formatAmount(136.8), "136.80");
  assert.equal(formatAmount(1234.5), "1'234.50");
});

test("faute 3 : le tiret laissé après le nom du client disparaît", () => {
  assert.equal(nomDuClient("Jean-Pierre Kuntzer -"), "Jean-Pierre Kuntzer");
  assert.equal(nomDuClient("Jean-Pierre Kuntzer –, "), "Jean-Pierre Kuntzer");
  assert.equal(nomDuClient("Jean-Pierre Kuntzer"), "Jean-Pierre Kuntzer");
  assert.equal(nomDuClient("Marie Dupont-Durand"), "Marie Dupont-Durand");
  assert.equal(nomDuClient(null), "");
});

test("faute 4 : le point à la fin du titre disparaît ; « etc. » et « … » restent", () => {
  assert.equal(titreDuDevis("Pose de nouveaux balcons à Corcelles-Cormondrèche."), "Pose de nouveaux balcons à Corcelles-Cormondrèche");
  assert.equal(titreDuDevis("Rénovation de la villa"), "Rénovation de la villa");
  assert.equal(titreDuDevis("Carrelage, faïence, etc."), "Carrelage, faïence, etc.");
  assert.equal(titreDuDevis("Travaux divers..."), "Travaux divers...");
  assert.equal(titreDuDevis("Travaux divers…"), "Travaux divers…");
});

test("faute 2, dans l'éditeur aussi : le champ du prix montre « 17.10 », sans jamais arrondir un prix à 4 décimales", () => {
  assert.equal(prixEcrit(17.1), "17.10");
  assert.equal(prixEcrit(45), "45.00");
  assert.equal(prixEcrit(49.55), "49.55");
  assert.equal(prixEcrit(0.024), "0.024");
});

test("restes techniques de l'IA ôtés à l'affichage pour l'équipe, lignes gardées", async () => {
  const { sansRestesIA } = await import("./ecriture");
  assert.equal(sansRestesIA("Vérifier nb d'étages, format et gamme. ```Wait```"), "Vérifier nb d'étages, format et gamme.");
  assert.equal(sansRestesIA("Hypothèse 1 `a`\n\nHypothèse 2"), "Hypothèse 1 a\n\nHypothèse 2");
  assert.equal(sansRestesIA(null), "");
});
