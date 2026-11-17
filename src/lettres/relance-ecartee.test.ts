import assert from "node:assert/strict";
import { test } from "node:test";
import { ecarteParLeTri } from "./relance-ecartee";

const P = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ligne = (company_id: string | null, decision: string, cochees: string[] = []) => ({ project_id: P, company_id, decision, cochees });

test("écarté pour l'entreprise (sa ligne, ou celle du chantier) : la relance ne se propose plus", () => {
  assert.equal(ecarteParLeTri([ligne(A, "ecarter")], A), true);
  assert.equal(ecarteParLeTri([ligne(null, "ecarter")], A), true);
});

test("gardé, plus tard, rien décidé, gardé pour une autre entreprise, écarté pour une autre : la relance reste", () => {
  assert.equal(ecarteParLeTri([ligne(A, "garder")], A), false);
  assert.equal(ecarteParLeTri([ligne(A, "plus_tard")], A), false);
  assert.equal(ecarteParLeTri([], A), false);
  assert.equal(ecarteParLeTri([ligne(null, "garder", [B])], A), false);
  assert.equal(ecarteParLeTri([ligne(B, "ecarter")], A), false);
});

test("la ligne de l'entreprise passe avant celle du chantier", () => {
  assert.equal(ecarteParLeTri([ligne(null, "ecarter"), ligne(A, "garder")], A), false);
  assert.equal(ecarteParLeTri([ligne(null, "garder"), ligne(A, "ecarter")], A), true);
});
