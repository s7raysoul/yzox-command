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

test("dernier passage : « Il a signé » dit ce qu'ouvre le bouton ; le rappel est une partie à lui, sans doublon du papier", () => {
  const src = readFileSync("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/rappel-devis.tsx", "utf8");
  assert.match(src, /export const GAGNE_SIGNE = "Il a signé";/);
  // La question garde « gagné » (choix du patron) ; le bouton, lui, dit le panneau qu'il ouvre.
  assert.match(src, /onClick=\{onGagne\}>\s*\{GAGNE_SIGNE\}/);
  assert.doesNotMatch(src, />\s*Gagné\s*</);
  assert.match(src, /data-rappel className="border-t border-filet px-\[18px\] py-3"/);
  const envoi = readFileSync("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/envoi.tsx", "utf8");
  // Après « Redonner le lien au client », avant les questions du client.
  assert.ok(envoi.indexOf("Redonner le lien au client\n") < envoi.indexOf("{rappel}"));
  assert.ok(envoi.indexOf("{rappel}") < envoi.indexOf("{questions.length > 0 && ("));
  // Remis en main propre avec un rappel dû : un seul bouton vers « Il l'a déjà signé sur le papier ».
  assert.match(envoi, /!envoi\.enSuspens && !devis\.rappel && \(/);
});
