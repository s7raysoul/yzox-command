import assert from "node:assert/strict";
import { test } from "node:test";
import { buildingLines, buildingSource, buildingSummary, registryDay, type Building } from "./regbl-codes";

function building(fields: Partial<Building> = {}): Building {
  return {
    egid: "1",
    egrid: null,
    lparz: null,
    gkat: null,
    gbauj: null,
    gbaup: null,
    gastw: null,
    ganzwhg: null,
    gwaerzh1: null,
    genh1: null,
    gwaerdath1: null,
    gwaerzw1: null,
    genw1: null,
    gwaerdatw1: null,
    distance_m: 0,
    ...fields,
  };
}

// Bâtiment 780878 de Crissier (registre du 1er novembre 2026).
const CRISSIER = building({
  egid: "780878",
  egrid: "CH207857113657",
  lparz: "952",
  gkat: 1030,
  gbauj: 1871,
  gbaup: 8011,
  gastw: 2,
  ganzwhg: 4,
  gwaerzh1: 7432,
  genh1: 7530,
  gwaerdath1: "2025-05-15",
  gwaerzw1: 7632,
  genw1: 7530,
  gwaerdatw1: "2025-05-15",
  distance_m: 3.9,
});

test("bâtiment : Crissier, quatre lignes, version courte et source", () => {
  assert.deepEqual(buildingLines(CRISSIER), [
    "Construit en 1871",
    "2 niveaux, 4 logements",
    "Chauffage : chaudière au mazout, renseigné le 15 mai 2025",
    "Eau chaude : chaudière au mazout",
  ]);
  assert.equal(buildingSummary(CRISSIER), "Construit en 1871, 2 niveaux, 4 logements. Chauffage : chaudière au mazout.");
  assert.equal(buildingSource(CRISSIER), "Registre fédéral des bâtiments et des logements (OFS), EGID 780878.");
  // La date du registre telle qu'il l'écrit.
  assert.deepEqual(buildingLines({ ...CRISSIER, gwaerdath1: "15.05.2025" })[2], "Chauffage : chaudière au mazout, renseigné le 15 mai 2025");
});

test("bâtiment : Genève, époque et chaudière à condensation au gaz", () => {
  const geneve = building({ gbaup: 8013, gastw: 6, ganzwhg: 18, gwaerzh1: 7434, genh1: 7520, gwaerdath1: "2021-01-01", gwaerzw1: 7634, genw1: 7520 });
  assert.deepEqual(buildingLines(geneve), [
    "Construit entre 1946 et 1960",
    "6 niveaux, 18 logements",
    "Chauffage : chaudière à condensation au gaz, renseigné le 1er janvier 2021",
    "Eau chaude : chaudière à condensation au gaz",
  ]);
  assert.equal(buildingLines(building({ gbaup: 8023 }))[0], "Construit en 2016 ou après");
  assert.equal(buildingLines(building({ gbaup: 8011 }))[0], "Construit avant 1919");
  // L'année exacte l'emporte sur l'époque.
  assert.equal(buildingLines(building({ gbauj: 1972, gbaup: 8015 }))[0], "Construit en 1972");
});

test("bâtiment : singuliers, aucun logement, parties absentes", () => {
  assert.deepEqual(buildingLines(building({ gastw: 1, ganzwhg: 1 })), ["1 niveau, 1 logement"]);
  assert.deepEqual(buildingLines(building({ gastw: 1, ganzwhg: 0 })), ["1 niveau, aucun logement"]);
  assert.deepEqual(buildingLines(building({ ganzwhg: 3 })), ["3 logements"]);
  assert.deepEqual(buildingLines(building({ gastw: 3 })), ["3 niveaux"]);
  assert.deepEqual(buildingLines(building()), []);
  assert.equal(buildingSummary(building()), null);
  assert.equal(buildingSummary(building({ gwaerzh1: 7410, genh1: 7501 })), "Chauffage : pompe à chaleur à l'air.");
});

test("bâtiment : date « - » omise, code inconnu omis, énergie omise", () => {
  assert.equal(buildingLines(building({ gwaerzh1: 7432, genh1: 7530, gwaerdath1: "-" }))[0], "Chauffage : chaudière au mazout");
  assert.deepEqual(buildingLines(building({ gwaerzh1: 7999, genh1: 7530 })), []);
  assert.deepEqual(buildingLines(building({ gbaup: 8099 })), []);
  assert.equal(buildingLines(building({ gwaerzh1: 7430, genh1: 7599 }))[0], "Chauffage : chaudière");
  assert.equal(buildingLines(building({ gwaerzh1: 7430, genh1: 7500 }))[0], "Chauffage : chaudière");
  assert.equal(buildingLines(building({ gwaerzh1: 7430, genh1: 7777 }))[0], "Chauffage : chaudière");
  assert.equal(registryDay("-"), null);
  assert.equal(registryDay("15.05.2025"), "2025-05-15");
  assert.equal(registryDay("2025-05-15"), "2025-05-15");
  assert.equal(registryDay(null), null);
});

test("bâtiment : phrases qui ne répètent pas le mot", () => {
  assert.equal(buildingLines(building({ gwaerzh1: 7460, genh1: 7580 }))[0], "Chauffage : raccordé au chauffage à distance");
  assert.equal(buildingLines(building({ gwaerzw1: 7660, genw1: 7581 }))[0], "Eau chaude : raccordé au chauffage à distance");
  assert.equal(buildingLines(building({ gwaerzh1: 7450, genh1: 7560 }))[0], "Chauffage : électrique central");
  assert.equal(buildingLines(building({ gwaerzh1: 7452, genh1: 7560 }))[0], "Chauffage : électrique direct");
  assert.equal(buildingLines(building({ gwaerzw1: 7650, genw1: 7560 }))[0], "Eau chaude : boiler électrique");
  assert.equal(buildingLines(building({ gwaerzw1: 7600, genw1: 7500 }))[0], "Eau chaude : pas de production d'eau chaude");
  assert.equal(buildingLines(building({ gwaerzh1: 7410, genh1: 7511 }))[0], "Chauffage : pompe à chaleur par sonde géothermique");
  assert.equal(buildingLines(building({ gwaerzh1: 7436, genh1: 7542 }))[0], "Chauffage : poêle aux granulés de bois");
});
