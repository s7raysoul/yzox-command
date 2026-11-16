import assert from "node:assert/strict";
import { test } from "node:test";
import { NOUVEAU_MAX, cachesParFiltre, fenetreSuivante, groupesParNote, lienNouveau } from "./en-tete-nouveau";

// En-tête de Nouveau (lot 13) : chaque nombre mène à sa part de la liste triée par note, et le filtre dit ce qu'il cache.

const par = { "5": 456, "4": 443, "3": 80, "2": 8, "1": 99, "0": 231 };

test("les groupes par note : leur nombre et leur place dans la liste ; la somme fait Nouveau", () => {
  const g = groupesParNote(par, 0);
  assert.deepEqual(g.map((x) => [x.texte, x.depart]), [["456 notés 5", 0], ["443 notés 4", 456], ["80 notés 3", 899], ["338 en dessous", 979]]);
  assert.equal(g.reduce((t, x) => t + x.n, 0), 1317);
  assert.equal(groupesParNote({ ...par, "5": 1 }, 2)[0].texte, "1 noté 5");
  assert.deepEqual(groupesParNote(par, 2).at(-1), { cle: "sans", texte: "2 pas encore notés", libelle: "pas notés", n: 2, noteMin: -1, depart: 1317 });
  assert.deepEqual(g.map((x) => x.libelle), ["notés 5", "notés 4", "notés 3", "en dessous"]);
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

// Parcours complet de Nouveau, « Voir la suite » après « Voir la suite », en écartant un avis de temps en temps : chaque avis
// resté dans la liste est vu, aucun n'est sauté, même au-delà de 500 lignes (le trou de l'étape 1).
type Suivante = typeof fenetreSuivante;
// Le calcul de l'étape 1 : au-delà de 500, départ + n, sans les avis décidés entre-temps.
const ancienne: Suivante = ({ depart, n }) => (n + 50 > NOUVEAU_MAX ? { a: depart + n, n: 50 } : { a: depart, n: n + 50 });

function parcourir(total: number, ecarterTous: number, relu: boolean, nDepart = 50, suivante: Suivante = fenetreSuivante) {
  let liste = Array.from({ length: total }, (_, i) => `a${i}`);
  const vus = new Set<string>();
  const ecartes = new Set<string>();
  let fenetre = { a: 0, n: nDepart };
  for (let tour = 0; tour < 1000 && fenetre.a < liste.length; tour++) {
    const lues = liste.slice(fenetre.a, fenetre.a + Math.min(fenetre.n, NOUVEAU_MAX));
    lues.forEach((id) => vus.add(id));
    // Le patron écarte un avis sur ecarterTous parmi ceux de la fenêtre qu'il n'a pas encore vus avant ce tour.
    const decides = lues.filter((id, i) => i % ecarterTous === 0 && !ecartes.has(id)).slice(0, 7);
    decides.forEach((id) => ecartes.add(id));
    liste = liste.filter((id) => !ecartes.has(id));
    // Sans relecture (clic tout de suite) : les décidés comptent ; après relecture : la fenêtre relue, plus rien de décidé.
    const relues = relu ? liste.slice(fenetre.a, fenetre.a + Math.min(fenetre.n, NOUVEAU_MAX)) : lues;
    if (relu) relues.forEach((id) => vus.add(id));
    fenetre = suivante({ depart: fenetre.a, n: fenetre.n, lues: relues.length, decidees: relu ? 0 : decides.length });
  }
  return { restants: liste, vus };
}

test("Nouveau parcouru en entier en écartant de temps en temps : chaque avis restant vu, aucun sauté", () => {
  for (const relu of [false, true]) {
    const { restants, vus } = parcourir(1317, 9, relu);
    assert.deepEqual(restants.filter((id) => !vus.has(id)), [], `aucun avis sauté (${relu ? "après relecture" : "sans relecture"})`);
  }
  // L'ancien calcul sautait les avis remontés : la même simulation le montre (la preuve que le test voit le trou).
  const avant = parcourir(1317, 9, false, 50, ancienne);
  assert.ok(avant.restants.filter((id) => !avant.vus.has(id)).length > 0);
});

test("n=1000 tapé à la main : 500 lus, la suite repart du 501e (jamais 500 lignes sautées)", () => {
  assert.deepEqual(fenetreSuivante({ depart: 0, n: 1000, lues: 500, decidees: 0 }), { a: 500, n: 50 });
  assert.deepEqual(fenetreSuivante({ depart: 0, n: 450, lues: 450, decidees: 3 }), { a: 0, n: 500 }, "sous 500, la page s'allonge depuis le même départ");
  assert.deepEqual(fenetreSuivante({ depart: 500, n: 50, lues: 50, decidees: 4 }), { a: 500, n: 100 }, "au-delà de 500, la page s'allonge de nouveau");
  assert.deepEqual(fenetreSuivante({ depart: 500, n: 500, lues: 500, decidees: 4 }), { a: 996, n: 50 });
  const { restants, vus } = parcourir(1317, 11, false, 1000);
  assert.deepEqual(restants.filter((id) => !vus.has(id)), []);
});
