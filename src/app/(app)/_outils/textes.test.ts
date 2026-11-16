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

test("phraseChantiersArchitecte : le total, puis ceux pour vos métiers, chacun nommé", async () => {
  const { phraseChantiersArchitecte } = await import("./textes");
  assert.equal(phraseChantiersArchitecte(5, 2), "5 chantiers, dont 2 pour vos métiers ces trois derniers mois.");
  assert.equal(phraseChantiersArchitecte(1, 0), "1 chantier, aucun pour vos métiers ces trois derniers mois.");
  assert.equal(phraseChantiersArchitecte(0, 0), null);
});

test("ligneEnvoi : l'adresse à laquelle la lettre est partie est dite", async () => {
  const { ligneEnvoi } = await import("./textes");
  assert.equal(ligneEnvoi("lettre", "Plâtrerie", "12 nov.", "info@bureau.ch"), "Lettre, Plâtrerie, envoyée le 12 nov., à info@bureau.ch");
  assert.equal(ligneEnvoi("offre", null, null, null), "Offre");
});

test("architectes : « chantiers en 3 mois » ne se dit plus seul, le nombre dit qu'il compte ceux pour vos métiers", async () => {
  const { readFileSync } = await import("node:fs");
  const liste = readFileSync("src/app/(app)/(coque)/architectes/page.tsx", "utf8");
  const fiche = readFileSync("src/app/(app)/(plein-ecran)/architectes/[id]/page.tsx", "utf8");
  assert.ok(!liste.includes('"en 3 mois"'));
  assert.ok(liste.includes('"pour vous en 3 mois"'));
  assert.ok(!fiche.includes("chantiers en 3 mois"));
  assert.match(fiche, /ligneEnvoi\(.*d\.recipient_email\)/);
});
