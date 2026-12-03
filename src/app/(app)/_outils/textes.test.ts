import assert from "node:assert/strict";
import { test } from "node:test";
import { compte, domaine, initiales, siteSur } from "./textes";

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
  // La ligne d'un bureau dans le carnet (4.12.2026) : sousTitreBureau (src/architects/carnet.ts), testée à part.
  const liste = readFileSync("src/architects/carnet.ts", "utf8");
  const fiche = readFileSync("src/app/(app)/(plein-ecran)/architectes/[id]/page.tsx", "utf8");
  assert.ok(!liste.includes('"en 3 mois"'));
  assert.ok(liste.includes('pour vous en 3 mois`'));
  assert.ok(!fiche.includes("chantiers en 3 mois"));
  assert.match(fiche, /ligneEnvoi\(.*d\.recipient_email\)/);
});
