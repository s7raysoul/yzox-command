import assert from "node:assert/strict";
import { test } from "node:test";
import { texteSuiteGarde, type SuiteGarde } from "./suite-garde";

test("après « Garder » : chaque suite réelle a sa phrase, jamais « la lettre se prépare » quand ce n'est pas le cas (B5)", () => {
  const suites: SuiteGarde[] = ["offre", "lettre_architecte", "lettre_requerant", "lettre_proprietaire", "sans_destinataire", "existe", "deja_ecrit", "echec"];
  const textes = suites.map((s) => texteSuiteGarde(s));
  assert.equal(new Set(textes).size, suites.length, "une phrase différente par cas");
  for (const s of ["existe", "deja_ecrit", "echec"] as const) assert.doesNotMatch(texteSuiteGarde(s)!, /se prépare/);
  assert.match(texteSuiteGarde("lettre_requerant")!, /^Pas d'architecte connu/);
  assert.equal(texteSuiteGarde(null), null, "avant la réponse : rien d'inventé");
});
