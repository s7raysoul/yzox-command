import assert from "node:assert/strict";
import { test } from "node:test";
import { LIBELLES_RESULTAT, RESULTATS_APPEL } from "@/offers/appel";
import { LIBELLES_APPEL_ECRAN, RESULTATS_APPEL_ECRAN } from "./appel-ecran";

test("l'écran propose exactement les résultats d'appel du suivi, avec les mêmes mots", () => {
  assert.deepEqual([...RESULTATS_APPEL_ECRAN], [...RESULTATS_APPEL]);
  for (const code of RESULTATS_APPEL) assert.equal(LIBELLES_APPEL_ECRAN[code].replace("…", " …").replace("  ", " "), LIBELLES_RESULTAT[code].replace("…", " …").replace("  ", " "));
});

test("étape 9 : la date de rappel proposée suit la règle du serveur (jamais un samedi ni un dimanche)", async () => {
  const { jourOuvrable } = await import("./appel-ecran");
  const { auJourOuvrable } = await import("@/offers/relance");
  for (const j of ["2026-11-16", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-28"]) assert.equal(jourOuvrable(j), auJourOuvrable(j));
});
