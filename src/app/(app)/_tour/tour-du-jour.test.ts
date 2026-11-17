import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { LigneChantier } from "@/chantiers/rail";
import { TOUR_MAX } from "@/chantiers/tour";
import { tourDuJour } from "./tour-du-jour";

// Lot 6 : un seul nombre. Le bouton de l'accueil et l'écran du tour passent par tourDuJour, sur la même lecture.
test("lot 6 : le bouton de l'accueil et l'écran du tour font le même calcul, sur la même lecture", () => {
  const accueil = readFileSync("src/app/(app)/(coque)/page.tsx", "utf8");
  const tour = readFileSync("src/app/(app)/(plein-ecran)/tour/page.tsx", "utf8");
  for (const source of [accueil, tour]) {
    assert.match(source, /lireAujourdhui\(supabase, choix \? \[choix\.id\] : null, TOUR_LECTURE\)/);
    assert.match(source, /tourDuJour\(rail\.lignes,/);
  }
  assert.match(accueil, /<BoutonTour nombre=\{tourDuJour\(rail\.lignes, \{ jour, actives: entreprises\.map\(\(e\) => e\.id\), choisie: choix\?\.id \?\? null \}\)\.length\} \/>/);
});

test("lot 6 : tourDuJour suit la règle des ✕ ✓ (entreprise inconnue : rien) et le plafond de douze", () => {
  const ligne = (cle: string): LigneChantier =>
    ({
      cle,
      projectId: cle,
      sorte: "enquete",
      finEnquete: "2026-11-18",
      delaiOffre: null,
      delaiOffreJour: null,
      listes: ["nouveau", "a_trier"],
      noteTri: 4,
      entreprisesChantier: [{ id: "A", cochee: true }],
      decisions: [],
      notes: [],
    }) as unknown as LigneChantier;
  const lignes = Array.from({ length: 14 }, (_, i) => ligne(`[Essai] ${i}`));
  assert.equal(tourDuJour(lignes, { jour: "2026-11-17", actives: ["A"], choisie: null }).length, TOUR_MAX);
  assert.equal(tourDuJour(lignes, { jour: "2026-11-17", actives: ["A"], choisie: null, max: Number.POSITIVE_INFINITY }).length, 14);
  assert.equal(tourDuJour(lignes, { jour: "2026-11-17", actives: ["A"], choisie: "Z" }).length, 0);
});
