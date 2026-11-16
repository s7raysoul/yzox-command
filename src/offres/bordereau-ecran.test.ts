import assert from "node:assert/strict";
import { test } from "node:test";
import { texteOui } from "./bordereau-ecran";

test("étape 14 (1) : le oui reprend la ligne « Fourniture | Pose » à regarder", () => {
  assert.equal(texteOui([]), "Oui, c'est la bonne colonne");
  assert.equal(texteOui([6]), "J'ai regardé la ligne 6 : oui, c'est la bonne colonne");
  assert.equal(texteOui([12, 6, 6]), "J'ai regardé les lignes 6 et 12 : oui, c'est la bonne colonne");
});
