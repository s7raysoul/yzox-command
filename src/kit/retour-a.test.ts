import assert from "node:assert/strict";
import { test } from "node:test";
import { retourA } from "./retour-a";

test("le libellé du retour s'accorde avec l'article", () => {
  assert.equal(retourA("le chantier"), "Retour au chantier");
  assert.equal(retourA("les lettres à imprimer"), "Retour aux lettres à imprimer");
  assert.equal(retourA("la recherche"), "Retour à la recherche");
  assert.equal(retourA("l'accueil"), "Retour à l'accueil");
  assert.equal(retourA("Chantiers"), "Retour à Chantiers");
});
