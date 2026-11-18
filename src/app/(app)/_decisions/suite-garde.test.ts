import assert from "node:assert/strict";
import { test } from "node:test";
import { suiteDesLettres, texteSuiteGarde, type SuiteGarde } from "./suite-garde";

test("après « Garder » : chaque suite réelle a sa phrase, jamais « la lettre se prépare » quand ce n'est pas le cas (B5)", () => {
  const suites: SuiteGarde[] = ["offre", "lettre_architecte", "lettres_architecte", "sans_destinataire", "lettres_sans_destinataire", "existe", "deja_ecrit", "echec", "en_partie"];
  const textes = suites.map((s) => texteSuiteGarde(s));
  assert.equal(new Set(textes).size, suites.length, "une phrase différente par cas");
  for (const s of ["existe", "deja_ecrit", "echec"] as const) assert.doesNotMatch(texteSuiteGarde(s)!, /se prépare/);
  // Le geste qui répare est dit (réessayer, depuis la page du chantier), sans nommer un bouton qui peut s'appeler « Préparer la
  // lettre » ou « Réessayer la lettre » selon l'état de la rédaction (G6).
  for (const s of ["echec", "en_partie"] as const) assert.match(texteSuiteGarde(s)!, /réessayez depuis la page du chantier\.$/, "le geste qui répare est dit");
  for (const s of suites) assert.doesNotMatch(texteSuiteGarde(s)!, /commune/, "plus jamais de lettre commune annoncée");
  assert.equal(texteSuiteGarde(null), null, "avant la réponse : rien d'inventé");
});

test("une lettre par entreprise : plusieurs entreprises, plusieurs lettres, chacune à son nom", () => {
  assert.equal(suiteDesLettres({ sorte: "preparation", n: 1, architecte: true }), "lettre_architecte");
  assert.equal(suiteDesLettres({ sorte: "preparation", n: 2, architecte: true }), "lettres_architecte");
  assert.match(texteSuiteGarde("lettres_architecte")!, /Une lettre par entreprise se prépare, chacune à son nom/);
  assert.equal(suiteDesLettres({ sorte: "preparation", n: 1, architecte: false }), "sans_destinataire");
  assert.equal(suiteDesLettres({ sorte: "preparation", n: 3, architecte: false }), "lettres_sans_destinataire");
  assert.equal(suiteDesLettres({ sorte: "existe" }), "existe");
  assert.equal(suiteDesLettres({ sorte: "deja_ecrit" }), "deja_ecrit");
  assert.equal(suiteDesLettres({ sorte: "echec", n: 1 }), "echec");
  assert.equal(suiteDesLettres({ sorte: "en_partie", prepare: 1, echecs: 1 }), "en_partie");
});

test("D3 : le message du « Garder » dit qu'une lettre ou une offre jamais modifiée est réécrite", async () => {
  const { texteSuiteGarde } = await import("./suite-garde");
  assert.equal(texteSuiteGarde("reecrite"), "La lettre existante n'avait jamais été modifiée : elle est réécrite avec la nouvelle mise en forme.");
  assert.equal(texteSuiteGarde("offre_reecrite"), "L'offre existante n'avait jamais été modifiée : elle est réécrite avec la nouvelle mise en forme.");
});

test("étape 14 (14) : « déjà préparée » ne dit pas « lettre » (c'est peut-être un appel)", async () => {
  const { texteSuiteGarde } = await import("./suite-garde");
  assert.equal(texteSuiteGarde("existe"), "Déjà préparée : rien n'est refait.");
});
