import assert from "node:assert/strict";
import { test } from "node:test";
import { AFFICHAGES, lireAffichage, lireSoleil, themeColorDe } from "./affichage";

test("réglage d'Affichage : un cookie inconnu ou absent vaut « Comme l'appareil »", () => {
  assert.equal(lireAffichage(undefined), "appareil");
  assert.equal(lireAffichage("sombre"), "sombre");
  assert.equal(lireAffichage("clair"), "clair");
  assert.equal(lireAffichage("appareil"), "appareil");
  assert.equal(lireAffichage("noir"), "appareil");
  assert.equal(lireAffichage(""), "appareil");
  assert.deepEqual(AFFICHAGES, ["appareil", "clair", "sombre"]);
});

test("Soleil : allumé seulement pour « 1 »", () => {
  assert.equal(lireSoleil("1"), true);
  assert.equal(lireSoleil("0"), false);
  assert.equal(lireSoleil(undefined), false);
  assert.equal(lireSoleil("true"), false);
});

test("couleur de la barre d'état : celle du fond de chaque réglage, Soleil d'abord", () => {
  assert.equal(themeColorDe("sombre", true), "#f7f9f8");
  assert.equal(themeColorDe("appareil", true), "#f7f9f8");
  assert.equal(themeColorDe("clair", false), "#edf1f0");
  assert.equal(themeColorDe("sombre", false), "#0a1013");
  assert.deepEqual(themeColorDe("appareil", false), [
    { media: "(prefers-color-scheme: light)", color: "#edf1f0" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1013" },
  ]);
});
