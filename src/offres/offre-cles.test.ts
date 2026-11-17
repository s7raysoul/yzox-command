import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Relecture finale du lot 4 (point 9) : React signalait une clé manquante dans CarteBordereau (« passed a child from
// OffrePage ») : chaque morceau que la page de l'offre passe à l'écran porte sa clé.
test("lot 4 : les morceaux passés par la page de l'offre ont chacun une clé", () => {
  const source = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/page.tsx", "utf8");
  for (const composant of ["DossierFiche", "DossierUpload", "EstimateUpload", "EstimateTable"]) {
    assert.match(source, new RegExp(`<${composant} key="[a-z-]+"`), composant);
  }
});

// Vu au navigateur (étape 16) : la case d'un prix refusé gardait son bord gris (cn n'enlève pas border-line-strong) ; le bord
// rouge doit l'emporter.
test("lot 4 : la case d'un prix refusé a le bord rouge sur le tableau de l'offre", () => {
  const source = readFileSync("src/app/(app)/(coque)/projets/[id]/estimate-table.tsx", "utf8");
  assert.ok(source.includes('etat?.sorte === "echec" && "border-danger!"'));
});
