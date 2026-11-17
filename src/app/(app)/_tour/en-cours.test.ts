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

// Ergonome 2, N5 : une ligne de la carte groupée ouvre le chantier ; son retour ramène à la carte groupée, pas à un tour recomposé.
test("carte groupée : le tour fini se garde à part pour y revenir, d'un autre jour il s'efface", async () => {
  const { cleGroupee, lireGroupee } = await import("./en-cours");
  assert.equal(cleGroupee("2026-11-17", null), "tour:groupee:2026-11-17:toutes");
  const fini = { cles: ["a", "b"], position: 2, decidees: ["a"], passees: ["b"] };
  assert.deepEqual(lireGroupee(aGarder(fini, new Set())), fini);
  // Le tour vide (la seule carte groupée) se reprend aussi.
  assert.deepEqual(lireGroupee(aGarder({ cles: [], position: 0, decidees: [], passees: [] }, new Set())), { cles: [], position: 0, decidees: [], passees: [] });
  // Un tour pas fini n'est pas une carte groupée ; illisible : rien.
  assert.equal(lireGroupee(JSON.stringify({ cles: ["a", "b"], position: 1, decidees: [], passees: [] })), null);
  assert.equal(lireGroupee("pas du JSON"), null);
  assert.deepEqual(clesEnCoursAnciennes(["tour:groupee:2026-11-16:A", "tour:groupee:2026-11-17:A"], "2026-11-17"), ["tour:groupee:2026-11-16:A"]);
});
