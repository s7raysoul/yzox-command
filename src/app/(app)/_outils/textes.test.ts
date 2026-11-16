import assert from "node:assert/strict";
import { test } from "node:test";
import { compte, domaine, initiales, ligneArchitecte, phraseArchitectes, phraseCoupee, siteSur } from "./textes";

test("compte : singulier jusqu'à 1, pluriel au-delà, nombres à la suisse", () => {
  assert.equal(compte(0, "bureau", "bureaux"), "0 bureau");
  assert.equal(compte(1, "bureau", "bureaux"), "1 bureau");
  assert.equal(compte(416, "bureau", "bureaux"), "416 bureaux");
  assert.match(compte(1024, "prix", "prix"), /^1.024 prix$/);
});

test("domaine et siteSur : le nom du site sans www, seulement http(s)", () => {
  assert.equal(domaine("https://www.bureau.ch/contact"), "bureau.ch");
  assert.equal(domaine("pas une adresse"), "pas une adresse");
  assert.equal(siteSur("https://bureau.ch"), "https://bureau.ch");
  assert.equal(siteSur("javascript:alert(1)"), null);
  assert.equal(siteSur(null), null);
});

test("phraseArchitectes : le total et ceux avec e-mail, avec ou sans recherche", () => {
  assert.equal(phraseArchitectes(416, 120, ""), "416 bureaux, dont 120 avec e-mail.");
  assert.equal(phraseArchitectes(0, 0, ""), "Aucun bureau pour l'instant.");
  assert.equal(phraseArchitectes(1, 0, "ritter"), "1 bureau pour « ritter », 0 avec e-mail.");
  assert.equal(phraseArchitectes(0, 0, "zzz"), "Aucun bureau pour « zzz ».");
});

test("ligneArchitecte : la localité puis l'e-mail quand il est connu, rien sinon", () => {
  assert.equal(ligneArchitecte("Bulle", "info@b.ch"), "Bulle, info@b.ch");
  assert.equal(ligneArchitecte("Bulle", null), "Bulle");
  assert.equal(ligneArchitecte(null, "info@b.ch"), "info@b.ch");
  assert.equal(ligneArchitecte(null, null), null);
});

test("phraseCoupee : seulement quand la liste est coupée", () => {
  assert.equal(phraseCoupee(200, 200, "bureaux"), null);
  assert.equal(phraseCoupee(200, 416, "bureaux"), "Les 200 premiers bureaux sur 416. Cherchez un nom pour trouver les autres.");
});

test("initiales : prénom et nom, une lettre seule, rien", () => {
  assert.equal(initiales("Marie-Claire Dubois"), "MD");
  assert.equal(initiales("élodie"), "É");
  assert.equal(initiales("  "), "?");
  assert.equal(initiales("Jean de la Fontaine"), "JF");
});
