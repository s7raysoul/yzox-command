import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Le jeu de départ de la base locale (supabase/seed.sql) nomme les entreprises comme en ligne : « APS Concept Carrelage »
// s'appelle « FS Carrelage » depuis le 15.11.2026 (migration 20261115140000_nom_court_fs_carrelage.sql).

test("le jeu de départ local nomme FS Carrelage par son nom actuel", () => {
  const seed = readFileSync(join(process.cwd(), "supabase/seed.sql"), "utf8");
  assert.match(seed, /\('FS Carrelage',/);
  assert.doesNotMatch(seed, /APS Concept Carrelage/);
});
