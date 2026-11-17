import assert from "node:assert/strict";
import { test } from "node:test";
import { retourApresSuppression } from "./retour";

test("retour après suppression : une adresse de l'application seulement", () => {
  assert.equal(retourApresSuppression("/chantiers?etape=devis"), "/chantiers?etape=devis");
  assert.equal(retourApresSuppression("/"), "/");
  for (const refuse of ["//exemple.invalid", "https://exemple.invalid", "/\\exemple", "/devis/accepter/x", "/Devis", "chantiers", "/a b", null, undefined, 3]) {
    assert.equal(retourApresSuppression(refuse), null, String(refuse));
  }
});
