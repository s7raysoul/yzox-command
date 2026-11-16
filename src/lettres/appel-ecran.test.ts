import assert from "node:assert/strict";
import { test } from "node:test";
import { LIBELLES_RESULTAT, RESULTATS_APPEL } from "@/offers/appel";
import { LIBELLES_APPEL_ECRAN, RESULTATS_APPEL_ECRAN } from "./appel-ecran";

test("l'écran propose exactement les résultats d'appel du suivi, avec les mêmes mots", () => {
  assert.deepEqual([...RESULTATS_APPEL_ECRAN], [...RESULTATS_APPEL]);
  for (const code of RESULTATS_APPEL) assert.equal(LIBELLES_APPEL_ECRAN[code].replace("…", " …").replace("  ", " "), LIBELLES_RESULTAT[code].replace("…", " …").replace("  ", " "));
});
