import assert from "node:assert/strict";
import { test } from "node:test";
import { aGarder, cleEnCours, clesEnCoursAnciennes, lireEnCours, reprendre } from "./en-cours";

// Second passage au navigateur (lot 6) : le nom du chantier ou « Quitter » puis revenir faisaient repartir le tour à « 1 sur
// 12 ». Le tour en cours se garde dans l'onglet et se reprend à la même carte, avec son avancement.

test("tour en cours : une clé par jour et par choix ; une lecture qui ne casse jamais", () => {
  assert.equal(cleEnCours("2026-11-17", null), "tour:en-cours:2026-11-17:toutes");
  assert.equal(cleEnCours("2026-11-17", "A"), "tour:en-cours:2026-11-17:A");
  assert.equal(lireEnCours(null), null);
  assert.equal(lireEnCours("pas du JSON"), null);
  assert.equal(lireEnCours("null"), null);
  assert.equal(lireEnCours('{"cles":["a"],"position":"0","decidees":[],"passees":[]}'), null);
  assert.equal(lireEnCours('{"cles":["a",2],"position":0,"decidees":[],"passees":[]}'), null);
  assert.deepEqual(lireEnCours('{"cles":["a","b"],"position":1,"decidees":[],"passees":["a"]}'), { cles: ["a", "b"], position: 1, decidees: [], passees: ["a"] });
});

test("tour en cours : un tour fini ou vide ne se reprend pas", () => {
  assert.equal(lireEnCours('{"cles":["a","b"],"position":2,"decidees":["a"],"passees":["b"]}'), null);
  assert.equal(lireEnCours('{"cles":[],"position":0,"decidees":[],"passees":[]}'), null);
  assert.equal(lireEnCours('{"cles":["a"],"position":-1,"decidees":[],"passees":[]}'), null);
});

test("tour en cours : une décision annulée se garde comme passée", () => {
  const brut = aGarder({ cles: ["a", "b", "c"], position: 2, decidees: ["a", "b"], passees: [] }, new Set(["b"]));
  assert.deepEqual(lireEnCours(brut), { cles: ["a", "b", "c"], position: 2, decidees: ["a"], passees: ["b"] });
});

test("tour en cours : repris à la même carte ; les cartes à venir décidées ailleurs sont retirées", () => {
  const e = { cles: ["a", "b", "c", "d"], position: 2, decidees: ["a"], passees: ["b"] };
  assert.deepEqual(reprendre(e, new Set(["c", "d"])), e);
  assert.deepEqual(reprendre(e, new Set(["d"])), { ...e, cles: ["a", "b", "d"] });
  assert.equal(reprendre(e, new Set(["a", "b"])), null);
});

test("tour en cours : les jours d'avant s'effacent", () => {
  assert.deepEqual(clesEnCoursAnciennes(["tour:en-cours:2026-11-16:toutes", "tour:en-cours:2026-11-17:A", "tour:passes:2026-11-16:toutes"], "2026-11-17"), ["tour:en-cours:2026-11-16:toutes"]);
});
