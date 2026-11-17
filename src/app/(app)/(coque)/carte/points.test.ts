import assert from "node:assert/strict";
import { test } from "node:test";
import { depuisTuple, entreprisesCarte, noteAvecToutes, etatPoint, lirePoint, marquesCommunes, NOTES_CARTE, notePoint, tonPoint, versTuple } from "./points";

// La Carte parle comme le reste : note de 0 à 5, étape, sortie des listes (map_points de la migration 20261117300000).

const AUJOURDHUI = "2026-11-17";
const row = (plus: Partial<Parameters<typeof lirePoint>[0]> = {}) => ({
  id: "p1",
  lat: 46.1801234,
  lon: 6.1409876,
  commune: " Carouge ",
  canton: "GE",
  kind: "enquete",
  note: 4,
  etape: "garde",
  hors_rail: null,
  fin: null,
  ...plus,
});

test("une ligne de map_points se lit sans rien deviner (étape ou note inconnues : nulles)", () => {
  const p = lirePoint(row());
  assert.equal(p.commune, "Carouge");
  assert.equal(p.lat, 46.18012);
  assert.equal(p.etape, "garde");
  assert.equal(lirePoint(row({ etape: "inconnue", note: 9, hors_rail: "nimporte" })).etape, null);
  assert.equal(lirePoint(row({ note: 9 })).note, null);
  assert.equal(lirePoint(row({ etape: null, hors_rail: "ecarte" })).horsRail, "ecarte");
  assert.deepEqual(depuisTuple(versTuple(p)), p);
});

test("teinte : orangé s'il ferme d'ici 7 jours, encre noté 4 ou 5, gris sinon, gris clair s'il est sorti des listes", () => {
  assert.equal(tonPoint(lirePoint(row({ fin: "2026-11-20" })), AUJOURDHUI), "presse");
  assert.equal(tonPoint(lirePoint(row()), AUJOURDHUI), "fort");
  assert.equal(tonPoint(lirePoint(row({ note: 3 })), AUJOURDHUI), "faible");
  assert.equal(tonPoint(lirePoint(row({ note: null })), AUJOURDHUI), "faible");
  // Écarté : il ne presse plus, même s'il ferme demain.
  assert.equal(tonPoint(lirePoint(row({ etape: null, hors_rail: "ecarte", fin: "2026-11-18" })), AUJOURDHUI), "sorti");
});

test("la bulle dit la note et l'étape en mots", () => {
  assert.equal(notePoint(4), "Noté 4/5");
  assert.equal(notePoint(null), "Pas encore noté");
  assert.equal(etatPoint({ etape: "contacte", horsRail: null }), "Contacté");
  assert.equal(etatPoint({ etape: null, horsRail: "delai_passe" }), "Délai manqué");
  assert.equal(etatPoint({ etape: null, horsRail: null }), null);
});

test("les communes comptent tous les points de la carte ; « Carouge » et « Carouge (GE) » n'en font qu'une", () => {
  const marques = marquesCommunes(
    [lirePoint(row({ id: "a" })), lirePoint(row({ id: "b", commune: "Carouge (GE)", note: 1 })), lirePoint(row({ id: "c", commune: "Carouge (GE)", etape: null, hors_rail: "ecarte", fin: AUJOURDHUI }))],
    AUJOURDHUI,
  );
  assert.equal(marques.length, 1);
  assert.equal(marques[0].key, "GE:carouge");
  assert.equal(marques[0].relevant, 3);
  // Le seul qui ferme aujourd'hui est écarté : la commune ne presse pas.
  assert.equal(marques[0].closingToday, false);
});

test("« Toutes » envoie null à map_points, une entreprise [son id], jamais un tableau vide (zéro point)", () => {
  assert.equal(entreprisesCarte(null), null);
  assert.equal(entreprisesCarte(undefined), null);
  assert.equal(entreprisesCarte(""), null);
  assert.deepEqual(entreprisesCarte("e1"), ["e1"]);
});

test("le filtre de note dit qu'il ne cache que les nouveaux mal notés", () => {
  assert.deepEqual(NOTES_CARTE.map((n) => n.texte), ["Cacher les nouveaux notés moins de 4", "Cacher les nouveaux notés moins de 5"]);
});

test("avec « Toutes », la légende dit que la note est la meilleure des entreprises", () => {
  assert.equal(noteAvecToutes(true), "Avec toutes les entreprises, la note est la meilleure des cinq : choisissez une entreprise pour voir la sienne.");
  assert.equal(noteAvecToutes(false), null);
});
