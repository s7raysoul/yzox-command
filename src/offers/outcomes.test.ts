import assert from "node:assert/strict";
import { test } from "node:test";
import { formatChf } from "./outcomes";

test("montant : « CHF » devant, apostrophe des milliers, centimes gardés", () => {
  assert.equal(formatChf(17915.5), "CHF 17'915.50");
  assert.equal(formatChf(210232.98), "CHF 210'232.98");
  assert.equal(formatChf(0.05), "CHF 0.05");
});

test("montant arrondi au franc, et montant entier sans centimes", () => {
  assert.equal(formatChf(17915.5, { round: true }), "CHF 17'916");
  assert.equal(formatChf(20000), "CHF 20'000");
  assert.equal(formatChf(0), "CHF 0");
  assert.equal(formatChf(37000.4, { round: true }), "CHF 37'000");
});
