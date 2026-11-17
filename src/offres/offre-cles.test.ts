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
