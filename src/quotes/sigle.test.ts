import assert from "node:assert/strict";
import { test } from "node:test";
import { sigleDevis } from "./sigle";

test("sigle du devis : lettres de l'entreprise et n°, séparés par une espace insécable", () => {
  assert.equal(sigleDevis("MS", "2026-002"), "MS 2026-002");
  assert.equal(sigleDevis("MS", "2026-002").replace(" ", " "), "MS 2026-002");
  assert.equal(sigleDevis("FSP", "2026-001"), "FSP 2026-001");
});

test("sigle sans lettres : le n° seul, sans espace devant", () => {
  assert.equal(sigleDevis("", "2026-002"), "2026-002");
  assert.equal(sigleDevis(" ", " 2026-002 "), "2026-002");
});
