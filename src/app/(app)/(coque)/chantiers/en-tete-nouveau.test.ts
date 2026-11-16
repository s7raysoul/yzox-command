import assert from "node:assert/strict";
import { test } from "node:test";
import { cachesParFiltre, groupesParNote, lienNouveau } from "./en-tete-nouveau";

// En-tête de Nouveau (lot 13) : chaque nombre mène à sa part de la liste triée par note, et le filtre dit ce qu'il cache.

const par = { "5": 456, "4": 443, "3": 80, "2": 8, "1": 99, "0": 231 };

test("les groupes par note : leur nombre et leur place dans la liste ; la somme fait Nouveau", () => {
  const g = groupesParNote(par, 0);
  assert.deepEqual(g.map((x) => [x.texte, x.depart]), [["456 notés 5", 0], ["443 notés 4", 456], ["80 notés 3", 899], ["338 en dessous", 979]]);
  assert.equal(g.reduce((t, x) => t + x.n, 0), 1317);
  assert.equal(groupesParNote({ ...par, "5": 1 }, 2)[0].texte, "1 noté 5");
  assert.deepEqual(groupesParNote(par, 2).at(-1), { cle: "sans", texte: "2 pas encore notés", n: 2, noteMin: -1, depart: 1317 });
});

test("le filtre « 4 et 5 » cache 418 avis, « 3 et plus » 338 ; « Tout » rien", () => {
  assert.equal(cachesParFiltre(par, 4), 418);
  assert.equal(cachesParFiltre(par, 3), 338);
  assert.equal(cachesParFiltre(par, null), 0);
});

test("l'adresse de Nouveau garde le filtre, la position, le nombre de lignes et l'entreprise", () => {
  assert.equal(lienNouveau({ note: null }, null), "/chantiers?etape=nouveau");
  assert.equal(lienNouveau({ note: 4, a: 456, n: 100 }, "c1"), "/chantiers?etape=nouveau&note=4&a=456&n=100&entreprise=c1");
});
