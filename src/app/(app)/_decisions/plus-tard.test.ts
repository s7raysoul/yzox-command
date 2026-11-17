import assert from "node:assert/strict";
import { test } from "node:test";
import { datesPlusTard, plusTardPossiblePour } from "./plus-tard";

// « Plus tard » ne propose jamais une date après l'échéance du chantier (vu au tour, 17.11.2026 : « Dans une semaine : mardi
// 24 novembre » pour une enquête qui finit le 19). Données simulées.
const JOUR = "2026-11-17";
const enquete = (fin: string | null, canton = "NE") => ({ sorte: "enquete" as const, finEnquete: fin, delaiOffreJour: null, canton });
const offre = (jour: string) => ({ sorte: "appel_offres" as const, finEnquete: null, delaiOffreJour: jour, canton: "GE" });

test("plus tard : une enquête qui finit avant une semaine ne propose que sa fin", () => {
  assert.deepEqual(datesPlusTard(enquete("2026-11-19", "VD"), JOUR), [{ titre: "À la fin de l'enquête", until: "2026-11-19" }]);
  // Vaud garde « Quand le permis est délivré » (ce n'est pas une date).
  assert.equal(plusTardPossiblePour(enquete("2026-11-19", "VD"), JOUR), true);
});

test("plus tard : une enquête lointaine garde une semaine et sa fin", () => {
  assert.deepEqual(datesPlusTard(enquete("2026-12-10"), JOUR), [
    { titre: "Dans une semaine", until: "2026-11-24" },
    { titre: "À la fin de l'enquête", until: "2026-12-10" },
  ]);
});

test("plus tard : une enquête qui finit aujourd'hui (hors Vaud) n'a plus de date : pas de « Plus tard »", () => {
  assert.deepEqual(datesPlusTard(enquete("2026-11-17"), JOUR), []);
  assert.equal(plusTardPossiblePour(enquete("2026-11-17"), JOUR), false);
});

test("plus tard : un appel d'offres ne revient jamais après son délai", () => {
  assert.deepEqual(datesPlusTard(offre("2026-11-18"), JOUR), []);
  assert.equal(plusTardPossiblePour(offre("2026-11-18"), JOUR), false);
  assert.deepEqual(datesPlusTard(offre("2026-11-30"), JOUR), [{ titre: "Dans une semaine", until: "2026-11-24" }]);
});

test("plus tard : sans échéance connue, une semaine ou un mois", () => {
  assert.deepEqual(datesPlusTard(enquete(null), JOUR), [
    { titre: "Dans une semaine", until: "2026-11-24" },
    { titre: "Dans un mois", until: "2026-12-17" },
  ]);
});
