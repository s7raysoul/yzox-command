import assert from "node:assert/strict";
import { test } from "node:test";
import { communeMarks, topCommunes, type MapPoint } from "@/map/territory";
import { nomCommune, phraseCarte, phraseFiltres, phraseSansPosition } from "./phrases";

// Carte (lot 7a) : la phrase du haut compte les points posés sur la carte, rien d'autre.

test("la phrase du haut", () => {
  assert.equal(phraseCarte(0, 30), "Aucun chantier sur la carte, pour ces 30 derniers jours.");
  assert.equal(phraseCarte(1, 7), "1 chantier sur la carte, publié ces 7 derniers jours.");
  assert.equal(phraseCarte(48, 90), "48 chantiers sur la carte, publiés ces 90 derniers jours.");
});

test("la phrase des filtres au téléphone", () => {
  assert.equal(phraseFiltres(undefined, undefined, 30), "Tous les chantiers, 30 jours");
  assert.equal(phraseFiltres("Appels d'offres", "Vaud", 7), "Appels d'offres, Vaud, 7 jours");
  // Les filtres d'étape et de note se disent aussi : jamais « Tous les chantiers » avec un filtre posé.
  assert.equal(phraseFiltres(undefined, undefined, 30, undefined, "5"), "Nouveaux notés moins de 5 cachés, 30 jours");
  assert.equal(phraseFiltres(undefined, "Vaud", 30, "Gardés", "4"), "Vaud, Gardés, nouveaux notés moins de 4 cachés, 30 jours");
});

test("« Carouge » et « Carouge (GE) » font une seule commune, nombres additionnés, écrite « Carouge » une fois", () => {
  const point = (id: string, commune: string, canton = "GE"): MapPoint => ({ id, heading: "x", commune, canton, kind: "enquete", lat: 46.18, lon: 6.14, score: 3, windowEnd: null });
  const marques = topCommunes(communeMarks([point("a", "Carouge"), point("b", "Carouge (GE)"), point("c", "Carouge (GE)"), point("d", "Carrouge", "VD")], "2026-11-16"));
  assert.deepEqual(
    marques.map((m) => [m.key, nomCommune(m.label), m.relevant]),
    [
      ["GE:carouge", "Carouge", 3],
      ["VD:carrouge", "Carrouge", 1],
    ],
  );
  assert.equal(nomCommune("Forel (Lavaux)"), "Forel (Lavaux)");
});

test("les avis sans position : dits toutes entreprises confondues, et tus quand un filtre d'étape ou de note est posé", () => {
  assert.equal(
    phraseSansPosition(123, false),
    "123 appels d'offres publiés sur simap (le site des marchés publics) n'ont pas de position : ils ne sont pas sur la carte. Ce nombre compte toutes les entreprises confondues.",
  );
  assert.match(phraseSansPosition(1, false) ?? "", /^1 appel d'offres publié sur simap .* n'a pas de position : il n'est pas sur la carte\./);
  assert.equal(phraseSansPosition(123, true), null);
  assert.equal(phraseSansPosition(0, false), null);
});
