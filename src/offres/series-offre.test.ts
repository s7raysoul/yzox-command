import assert from "node:assert/strict";
import { test } from "node:test";
import { seriesDeLOffre, type SerieLue } from "./series-offre";

// Relecture finale du lot 4 (point 4) : une série ajoutée depuis l'offre d'une entreprise ne vaut que pour elle (simulé).
const S = (id: string, company_id?: string | null): SerieLue => ({ id, name: `${id}.xlsx`, lisible: true, remplissable: true, raison: null, deposee_le: "2026-11-17T10:00:00Z", company_id });

test("lot 4 : l'offre de A montre les séries du dossier et les siennes, jamais celles de B", () => {
  const lues = [S("dossier", null), S("de-a", "A"), S("de-b", "B")];
  assert.deepEqual(seriesDeLOffre(lues, "A", "de-a", "dossier").map((s) => [s.id, s.choisie, s.chiffree]), [
    ["dossier", false, true],
    ["de-a", true, false],
  ]);
  assert.deepEqual(seriesDeLOffre(lues, "B", null, null).map((s) => s.id), ["dossier", "de-b"]);
  // La base d'avant (sans la colonne) : toutes les séries, comme avant.
  assert.deepEqual(seriesDeLOffre([S("x"), S("y")], "A", null, null).map((s) => s.id), ["x", "y"]);
});
