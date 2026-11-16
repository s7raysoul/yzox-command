import assert from "node:assert/strict";
import { test } from "node:test";
import { decidePourTous, decisionPour, estGarde, gardePour, type LigneTri } from "./decisions-lues";

// Lire les décisions par entreprise comme la base : la sienne, sinon celle de tout le chantier.

const P = "p";
const l = (company_id: string | null, decision: string, cochees: string[] = []): LigneTri => ({ project_id: P, company_id, decision, cochees });

test("la décision d'une entreprise : la sienne, sinon celle de tout le chantier ; « non retenue » si gardé pour d'autres", () => {
  const lignes = [l(null, "garder", ["a"]), l("b", "ecarter")];
  assert.equal(decisionPour(lignes, "a")?.decision, "garder");
  assert.equal(decisionPour(lignes, "b")?.decision, "ecarter");
  assert.equal(decisionPour(lignes, "c")?.decision, "non_retenue");
  assert.equal(decisionPour([l("a", "garder")], "b"), null, "gardé pour A seule : rien de décidé pour B");
});

test("gardé pour qui, et écarté pour tout le monde", () => {
  assert.deepEqual(gardePour([l("a", "garder"), l("b", "ecarter")]), { ids: ["a"], toutes: false });
  assert.deepEqual(gardePour([l(null, "garder")]), { ids: [], toutes: true });
  assert.equal(estGarde([l("b", "plus_tard")]), false);
  assert.equal(decidePourTous([l(null, "ecarter")], "ecarter"), true);
  assert.equal(decidePourTous([l("a", "ecarter")], "ecarter", ["a", "b"]), false, "B n'a rien décidé");
  assert.equal(decidePourTous([l("a", "ecarter"), l("b", "ecarter")], "ecarter", ["a", "b"]), true);
  assert.equal(decidePourTous([], "ecarter"), false);
});

