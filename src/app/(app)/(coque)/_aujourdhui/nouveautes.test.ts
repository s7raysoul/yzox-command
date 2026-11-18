import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { NombresDuMatin } from "@/today/nombres-du-matin";
import { LIEN_ARRIVES, Nouveautes } from "./nouveautes";

// La ligne sous la date d'Aujourd'hui : l'état de la collecte de ce matin et ses nouveautés, avec les phrases du développeur.

const zero = { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
const n = (plus: Partial<NombresDuMatin>): NombresDuMatin => ({
  jour: "2026-11-16",
  derniereCollecte: "2026-11-06T05:00:00Z",
  collecte: "faite",
  depuis: null,
  nouveau: 1317,
  nouveauxDuMatin: 0,
  nouveauxDuMatinParNote: zero,
  nouveauxDuMatinSansNote: 0,
  nouveauxDuMatinForts: 0,
  finProche: 29,
  finProcheADecider: 3,
  ...plus,
});
const rendu = (nombres: NombresDuMatin) => renderToStaticMarkup(createElement(Nouveautes, { nombres, maintenant: Date.parse("2026-11-16T09:00:00Z") }));

test("collecte faite : « 37 nouveaux avis ce matin, dont 12 notés 4 ou 5 et 8 pas encore notés. », qui ouvre « Arrivés ce matin »", () => {
  const html = rendu(n({ nouveauxDuMatin: 37, nouveauxDuMatinForts: 12, nouveauxDuMatinSansNote: 8 }));
  assert.match(html, /37 nouveaux avis ce matin, dont 12 notés 4 ou 5 et 8 pas encore notés\./);
  assert.match(html, new RegExp(`href="${LIEN_ARRIVES.replace("?", "\\?")}"`));
  assert.match(rendu(n({})), /Aucun nouvel avis ce matin\./, "collecte faite et rien de neuf : on peut le dire");
});

test("sans collecte ce matin : jamais « aucun nouvel avis » ; l'échec mène aux Réglages ; arrêtée : rien ici (la ligne du haut)", () => {
  for (const collecte of ["pas_encore", "en_cours", "en_erreur", null] as const) assert.doesNotMatch(rendu(n({ collecte })), /Aucun nouvel avis/);
  // État inconnu ou absent : jamais « en cours » ; « n'a pas pu être lu », avec les Réglages.
  const inconnu = rendu(n({ collecte: null }));
  assert.doesNotMatch(inconnu, /en cours/);
  assert.match(inconnu, /L&#x27;état de la collecte de ce matin n&#x27;a pas pu être lu\./);
  assert.match(inconnu, /href="\/parametres#collecte"/);
  const erreur = rendu(n({ collecte: "en_erreur" }));
  assert.match(erreur, /Pas de collecte ce matin : elle a échoué\. Dernière collecte : 6 novembre\./);
  assert.match(erreur, /href="\/parametres#collecte"/);
  assert.match(rendu(n({ collecte: "pas_encore" })), /elle n&#x27;a pas encore eu lieu/);
  assert.equal(rendu(n({ collecte: "arretee" })), "");
});
