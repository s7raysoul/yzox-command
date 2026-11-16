import assert from "node:assert/strict";
import { test } from "node:test";
import { communeMarks, topCommunes, type MapPoint } from "@/map/territory";
import { nomCommune, phraseCarte, phraseFiltres } from "./phrases";

// Carte (lot 7a) : la phrase du haut compte les points posés sur la carte, rien d'autre.

test("la phrase du haut", () => {
  assert.equal(phraseCarte(0, 30, false), "Aucun chantier publié ces 30 derniers jours n'a de position sur la carte.");
  assert.equal(phraseCarte(1, 7, false), "1 chantier sur la carte, publiés ces 7 derniers jours.");
  assert.equal(phraseCarte(48, 90, true), "48 chantiers sur la carte (ceux « peut-être pour vous » compris), publiés ces 90 derniers jours.");
});

test("la phrase des filtres au téléphone", () => {
  assert.equal(phraseFiltres(undefined, undefined, 30), "Tous les chantiers, 30 jours");
  assert.equal(phraseFiltres("Appels d'offres", "Vaud", 7), "Appels d'offres, Vaud, 7 jours");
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
