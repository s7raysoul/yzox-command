import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LeClientLira } from "./client-lira";
import { depuisServeur, totaux } from "./postes";

// « Le client lira » : les lignes exactes de sa page et du PDF (lignesDesTotaux), TVA comprise, « Total TTC sans option ».

const poste = (designation: string, unitPrice: number | null, option = false) => ({ cfc: null, designation, quantity: 10, unit: "m2", unitPrice, option, ia: false, confiance: null, source: null, note: null, modifie: false, lie: false, prixBibliotheque: null, question: null });

test("rabais, TVA et « Total TTC sans option » : les lignes du client, dans son ordre", () => {
  const postes = depuisServeur([poste("Carrelage", 100), poste("Plinthe", 20, true)]);
  const remise = { rabais: { sorte: "pourcent" as const, valeur: 10 }, escompte: null };
  const html = renderToStaticMarkup(createElement(LeClientLira, { totaux: totaux(postes, remise), remise, options: true }));
  const texte = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
  assert.match(texte, /Total des travaux\|1&#x27;000\.00\|Rabais 10 %\|–100\.00\|Total hors TVA\|900\.00\|TVA 8\.1 %\|72\.90\|Total TTC sans option\|CHF 972\.90/);
});

test("sans option ni rabais : « Total TTC » ; un prix manquant se dit avec les mots du client", () => {
  const postes = depuisServeur([poste("Carrelage", 100), poste("Plinthe", null)]);
  const remise = { rabais: null, escompte: null };
  const html = renderToStaticMarkup(createElement(LeClientLira, { totaux: totaux(postes, remise), remise, options: false }));
  assert.match(html, />Total TTC</);
  assert.doesNotMatch(html, /Total des travaux|sans option/);
  assert.match(html, /TVA 8\.1 %/);
  assert.match(html, /Total sans le poste au prix à confirmer\./);
});
