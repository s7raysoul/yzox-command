import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ENVOI_SESSION, ENVOI_TROP_GROS, phraseDuStockage } from "@/estimates/envoi-fichier";

// Relecture finale du lot 4 (point 5) : « Ajouter une autre série de prix » dit le refus du stockage en clair, jamais son
// message brut (souvent en anglais).
test("lot 4 : l'ajout d'une série dit le refus du stockage en clair", () => {
  const source = readFileSync("src/app/(app)/_offre/ajouter-serie.tsx", "utf8");
  assert.match(source, /setErreur\(phraseDuStockage\(error\)\)/);
  assert.doesNotMatch(source, /error\.message/);
  // Les refus simulés du stockage, tels que l'écran les dira.
  assert.equal(phraseDuStockage({ statusCode: "413", message: "The object exceeded the maximum allowed size" }), ENVOI_TROP_GROS);
  assert.equal(phraseDuStockage({ statusCode: 403, message: "new row violates row-level security policy" }), ENVOI_SESSION);
});
