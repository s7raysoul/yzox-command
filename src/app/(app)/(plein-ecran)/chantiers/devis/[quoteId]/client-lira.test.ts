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
  const html = renderToStaticMarkup(createElement(LeClientLira, { totaux: totaux(postes, remise), remise, options: 1 }));
  const texte = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
  assert.match(texte, /Total des travaux\|1&#x27;000\.00\|Rabais 10 %\|–100\.00\|Total hors TVA\|900\.00\|TVA 8\.1 %\|72\.90\|Total TTC sans option\|CHF 972\.90/);
});

test("sans option ni rabais : « Total TTC » ; un prix manquant se dit avec les mots du client", () => {
  const postes = depuisServeur([poste("Carrelage", 100), poste("Plinthe", null)]);
  const remise = { rabais: null, escompte: null };
  const html = renderToStaticMarkup(createElement(LeClientLira, { totaux: totaux(postes, remise), remise, options: 0 }));
  assert.match(html, />Total TTC</);
  assert.doesNotMatch(html, /Total des travaux|sans option/);
  assert.match(html, /TVA 8\.1 %/);
  assert.match(html, /Total sans le poste au prix à confirmer\./);
});

test("rabais en pour cent et options : « Le client lira » montre la phrase de sa page (« … s'applique aussi aux options choisies. »)", () => {
  const postes = depuisServeur([poste("Carrelage", 100), poste("Plinthe", 20, true)]);
  const pourcent = { rabais: { sorte: "pourcent" as const, valeur: 5 }, escompte: null };
  const html = renderToStaticMarkup(createElement(LeClientLira, { totaux: totaux(postes, pourcent), remise: pourcent, options: 1 }));
  assert.match(html, /Le rabais de 5 % s&#x27;applique aussi aux options choisies\.|Le rabais de 5 % s'applique aussi aux options choisies\./);
  // Sans option, ou un rabais en montant : pas de phrase.
  assert.doesNotMatch(renderToStaticMarkup(createElement(LeClientLira, { totaux: totaux(postes, pourcent), remise: pourcent, options: 0 })), /aux options choisies/);
  const montant = { rabais: { sorte: "montant" as const, valeur: 50 }, escompte: null };
  assert.doesNotMatch(renderToStaticMarkup(createElement(LeClientLira, { totaux: totaux(postes, montant), remise: montant, options: 1 })), /aux options choisies/);
});

test("la phrase du rabais sur les options vient de ligneRabaisOptions (jamais réécrite ici), comme l'escompte de ligneEscompte", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const vue = readFileSync(fileURLToPath(new URL("./client-lira.tsx", import.meta.url)), "utf8");
  assert.match(vue, /\{ligneRabaisOptions\(remise, options\) && <p[^>]*>\{ligneRabaisOptions\(remise, options\)\}<\/p>\}/);
  assert.doesNotMatch(vue, /s'applique aussi aux options/);
});
