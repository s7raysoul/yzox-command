import assert from "node:assert/strict";
import { test } from "node:test";
import { codePrincipal, grouperPrix, titreGroupe, type Prix } from "./groupes";

const prix = (id: string, cfc: string | null): Prix => ({ id, cfc, designation: `Poste ${id}`, unit: "m2", unit_price: 10, notes: null });

test("codePrincipal : le code avant le point, rien sans code", () => {
  assert.equal(codePrincipal("281.1"), "281");
  assert.equal(codePrincipal(" 23 "), "23");
  assert.equal(codePrincipal(""), null);
  assert.equal(codePrincipal(null), null);
});

test("titreGroupe : le nom connu du code, sinon le code seul", () => {
  assert.equal(titreGroupe("271"), "271 Plâtrerie");
  assert.equal(titreGroupe("999"), "CFC 999");
  // Un code que le référentiel ne nomme que par ses sous-codes : son nom de famille (D5).
  assert.equal(titreGroupe("282"), "282 Revêtements de paroi");
  assert.equal(titreGroupe("toString"), "CFC toString");
  assert.equal(titreGroupe(null), "Sans code CFC");
});

test("grouperPrix : un groupe par code principal dans l'ordre lu, les prix sans code à la fin, aucun prix perdu", () => {
  const liste = [prix("a", "271.1"), prix("b", "271"), prix("c", "281.6"), prix("d", null), prix("e", "281")];
  const groupes = grouperPrix(liste);
  assert.deepEqual(
    groupes.map((g) => [g.titre, g.prix.map((p) => p.id)]),
    [
      ["271 Plâtrerie", ["a", "b"]],
      ["281 Chapes et revêtements de sol", ["c", "e"]],
      ["Sans code CFC", ["d"]],
    ],
  );
  assert.equal(groupes.reduce((n, g) => n + g.prix.length, 0), liste.length);
});
