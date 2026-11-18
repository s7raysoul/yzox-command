import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { datesProposees } from "@/quotes/rappel-mots";

// Le rappel sur la page du devis : les dates proposées, et l'écran qui se relit sur un refus « rechargez la page ».

test("les dates proposées : dans une semaine, deux semaines, un mois, jamais un week-end", () => {
  // Vendredi 18 décembre 2026 : +7 le vendredi 25, +14 le vendredi 1er janvier, +30 le dimanche 17 → lundi 18.
  assert.deepEqual(datesProposees("2026-12-18"), [
    { titre: "Dans une semaine", jour: "2026-12-25" },
    { titre: "Dans deux semaines", jour: "2027-01-01" },
    { titre: "Dans un mois", jour: "2027-01-18" },
  ]);
});

test("les issues passent par leurs chemins ; un refus « rechargez la page » relit la page ; « Annuler » rappelle devis_annuler_laisser", () => {
  const src = readFileSync("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/rappel-devis.tsx", "utf8");
  assert.match(src, /if \(r\.relire\) router\.refresh\(\);/);
  assert.match(src, /annuler: async \(\) => \{\n\s+const u = await auReseau\(\(\) => annulerLeLaisserDuDevis\(devis\.id, devis\.companyId, laisseLe\)\);/);
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/ecran-devis.tsx", "utf8");
  assert.match(ecran, /<RappelDuDevis devis=\{devis\} onGagne=\{\(\) => setPanneau\("papier"\)\} onPerdu=\{\(\) => setPanneau\("abandon"\)\} \/>/);
});
