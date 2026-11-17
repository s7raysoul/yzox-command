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

test("étape 14 (12) : une liste à imprimer vide propose de revenir au chantier ou à l'accueil", async () => {
  const { boutonsListeVide } = await import("./retour");
  assert.deepEqual(boutonsListeVide({ href: "/", label: "Aujourd'hui" }), [{ href: "/", texte: "Revenir à Aujourd'hui", principal: true }]);
  assert.deepEqual(
    boutonsListeVide({ href: "/chantiers/p1/lettre/c1", label: "la lettre" }).map((b) => [b.href, b.texte, b.principal]),
    [
      ["/chantiers/p1", "Revenir au chantier", true],
      ["/chantiers/p1/lettre/c1", "Revenir à la lettre", false],
      ["/", "Revenir à Aujourd'hui", false],
    ],
  );
});
