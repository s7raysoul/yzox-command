import assert from "node:assert/strict";
import { test } from "node:test";
import { suiteDuDestinataire, texteSuiteGarde, type SuiteGarde } from "./suite-garde";

test("après « Garder » : chaque suite réelle a sa phrase, jamais « la lettre se prépare » quand ce n'est pas le cas (B5)", () => {
  const suites: SuiteGarde[] = [
    "offre",
    "lettre_architecte",
    "appel_architecte",
    "lettre_requerant",
    "lettre_proprietaire",
    "requerant_sans_adresse_architecte",
    "proprietaire_sans_adresse_architecte",
    "sans_destinataire",
    "existe",
    "deja_ecrit",
    "echec",
  ];
  const textes = suites.map((s) => texteSuiteGarde(s));
  assert.equal(new Set(textes).size, suites.length, "une phrase différente par cas");
  for (const s of ["existe", "deja_ecrit", "echec"] as const) assert.doesNotMatch(texteSuiteGarde(s)!, /se prépare/);
  assert.match(texteSuiteGarde("lettre_requerant")!, /^Pas d'architecte connu/);
  assert.equal(texteSuiteGarde(null), null, "avant la réponse : rien d'inventé");
});

test("après « Garder » : la suite d'après le destinataire choisi ; « Pas d'architecte connu » seulement si aucun n'est nommé (B)", () => {
  assert.equal(suiteDuDestinataire({ kind: "architecte", channel: "email", architecte: "[Essai] Bureau" }), "lettre_architecte");
  assert.equal(suiteDuDestinataire({ kind: "architecte", channel: "telephone", architecte: "[Essai] Bureau" }), "appel_architecte");
  assert.equal(suiteDuDestinataire({ kind: "requerant", channel: "courrier", architecte: "[Essai] Bureau" }), "requerant_sans_adresse_architecte");
  assert.match(texteSuiteGarde("requerant_sans_adresse_architecte")!, /^Pas d'adresse pour l'architecte : la lettre ira au requérant/);
  assert.equal(suiteDuDestinataire({ kind: "requerant", channel: "courrier", architecte: null }), "lettre_requerant");
  assert.equal(suiteDuDestinataire({ kind: "proprietaire", channel: "courrier", architecte: " " }), "lettre_proprietaire");
  assert.equal(suiteDuDestinataire({ kind: "architecte", channel: null, architecte: "[Essai] Bureau" }), "sans_destinataire");
});
