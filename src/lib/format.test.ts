import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCount } from "@/estimates/numbers";
import { clockLabel, formatRate, longDate, longDateTime, relativeDateTime, relativeDay, shortDate } from "./format";

test("date courte : « 1er » pour le premier du mois, année seulement si elle n'est pas celle d'aujourd'hui", () => {
  assert.equal(shortDate("2026-11-01", "2026-11-01"), "1er nov.");
  assert.equal(shortDate("2025-11-01", "2026-11-01"), "1er nov. 2025");
  assert.equal(shortDate("2026-10-28", "2026-11-01"), "28 oct.");
  assert.equal(shortDate("2026-02-11", "2026-11-01"), "11 févr.");
  assert.equal(shortDate(null), null);
  // Un instant se lit au jour de Zurich : 31 octobre à 23 h 30 UTC, c'est le 1er novembre en Suisse.
  assert.equal(shortDate("2026-10-31T23:30:00Z", "2026-11-01"), "1er nov.");
  assert.equal(shortDate("2026-07-01T10:00:00Z", "2026-11-01"), "1er juil.");
});

test("date longue : toujours avec l'année", () => {
  assert.equal(longDate("2026-11-01"), "1er novembre 2026");
  assert.equal(longDate("2026-12-04"), "4 décembre 2026");
  assert.equal(longDate("2025-05-15"), "15 mai 2025");
  assert.equal(longDate(undefined), null);
});

test("date et heure longues, à l'heure de Zurich", () => {
  assert.equal(longDateTime("2026-11-01T00:15:01Z"), "1er novembre 2026 à\u00a01\u00a0h\u00a015");
  assert.equal(longDateTime("2026-12-04T10:00:00Z"), "4 décembre 2026 à\u00a011\u00a0h");
  assert.equal(longDateTime("2026-08-01T07:05:00Z"), "1er août 2026 à\u00a09\u00a0h\u00a005");
  assert.equal(longDateTime(null), null);
});

test("heure : « 19 h », « 9 h 05 », jamais coupée en fin de ligne (espaces insécables)", () => {
  assert.equal(clockLabel("19:00"), "19\u00a0h");
  assert.equal(clockLabel("19:01"), "19\u00a0h\u00a001");
  assert.equal(clockLabel("09:05"), "9\u00a0h\u00a005");
  assert.equal(clockLabel("00:15"), "0\u00a0h\u00a015");
  // Heure pleine : sans minutes, comme longDateTime (« 19 h » et non « 19 h 00 »).
  assert.equal(relativeDateTime("2026-10-31T18:00:00Z", "2026-11-01"), "hier à\u00a019\u00a0h");
  assert.doesNotMatch(longDateTime("2026-11-01T00:15:01Z") ?? "", /à [0-9]| h |h [0-9]/);
});

test("instant relatif : « le 1er novembre à 9 h 05 », année si elle diffère", () => {
  assert.equal(relativeDateTime("2026-11-01T08:05:00Z", "2026-11-03"), "le 1er novembre à\u00a09\u00a0h\u00a005");
  assert.equal(relativeDateTime("2026-11-01T08:05:00Z", "2026-11-01"), "aujourd'hui à\u00a09\u00a0h\u00a005");
  assert.equal(relativeDateTime("2026-10-31T14:10:00Z", "2026-11-01"), "hier à\u00a015\u00a0h\u00a010");
  assert.equal(relativeDateTime("2025-10-26T14:10:00Z", "2026-11-01"), "le 26 octobre 2025 à\u00a015\u00a0h\u00a010");
  assert.equal(relativeDay("2026-11-01", "2026-11-05"), "Dimanche 1er novembre");
  assert.equal(relativeDay("2026-10-28", "2026-11-05"), "Mercredi 28 octobre");
});

test("taux : arrondi à l'unité, espace insécable, tiret sans total", () => {
  assert.equal(formatRate(3, 4), "75 %");
  assert.equal(formatRate(1, 3), "33 %");
  assert.equal(formatRate(4, 4), "100 %");
  assert.equal(formatRate(0, 0), "—");
});

test("décompte : écriture suisse, sans Intl", () => {
  assert.equal(formatCount(1061), "1'061");
  assert.equal(formatCount(1525), "1'525");
  assert.equal(formatCount(36), "36");
  assert.equal(formatCount(0), "0");
  assert.equal(formatCount(1234567), "1'234'567");
});
