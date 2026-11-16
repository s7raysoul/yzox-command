import assert from "node:assert/strict";
import { test } from "node:test";
import { avecRetour, nomRetour, retourSur } from "./retour";

test("le retour n'accepte qu'un chemin de l'application", () => {
  assert.equal(retourSur("/chantiers/a/offre/b"), "/chantiers/a/offre/b");
  assert.equal(retourSur(["/lettres-a-imprimer"]), "/lettres-a-imprimer");
  assert.equal(retourSur("//exemple.ch"), null);
  assert.equal(retourSur("https://exemple.ch"), null);
  assert.equal(retourSur("/\\exemple.ch"), null);
  assert.equal(retourSur("/reglages"), null);
  assert.equal(retourSur(undefined), null);
});

test("le nom du retour et le lien", () => {
  assert.equal(nomRetour("/chantiers/a/offre/b"), "l'offre");
  assert.equal(nomRetour("/chantiers/a/lettre/b?x=1"), "la lettre");
  assert.equal(avecRetour("/carte-entreprise/c", "/chantiers/a/offre/b"), "/carte-entreprise/c?retour=%2Fchantiers%2Fa%2Foffre%2Fb");
  assert.equal(avecRetour("/x?y=1", "/chantiers/a"), "/x?y=1&retour=%2Fchantiers%2Fa");
});
