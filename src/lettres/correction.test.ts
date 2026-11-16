import assert from "node:assert/strict";
import { test } from "node:test";
import { formulaireCorrection } from "./correction";

test("étape 14 (3) : corriger la lettre de l'offre sur place n'envoie que le texte, avec l'état lu", () => {
  const f = formulaireCorrection({ statut: "brouillon", envoyeLe: null, empreinte: "abc" }, { cover_letter: "Madame, Monsieur," });
  assert.equal(f.get("intent"), "save");
  assert.equal(f.get("statut_lu"), "brouillon");
  assert.equal(f.get("envoye_le"), "");
  assert.equal(f.get("contenu_lu"), "abc");
  assert.equal(f.get("cover_letter"), "Madame, Monsieur,");
  assert.equal(f.has("status"), false, "le statut ne change pas");
  assert.equal(f.has("recipient_email"), false, "le destinataire ne change pas");
});
