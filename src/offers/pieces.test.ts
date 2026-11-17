import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PIECES, lirePieces, nouvellePiece, piecesChangees } from "./pieces";

test("pièces à joindre : la liste envoyée, nettoyée ; absente, rien ne change ; illisible ou trop longue, refusée", () => {
  assert.equal(lirePieces(null), undefined);
  assert.deepEqual(lirePieces(JSON.stringify([{ item: "  Attestation  SUVA ", status: "dans_le_profil", note: "" }, { item: "", status: "a_preparer" }, { item: "Plan", status: "inconnu" }])), {
    pieces: [
      { item: "Attestation SUVA", status: "dans_le_profil", note: "" },
      { item: "Plan", status: "a_preparer", note: "" },
    ],
  });
  assert.ok("error" in (lirePieces("{") as object));
  assert.ok("error" in (lirePieces(JSON.stringify({ item: "x" })) as object));
  assert.ok("error" in (lirePieces(JSON.stringify(Array.from({ length: MAX_PIECES + 1 }, (_, i) => ({ item: `P${i}` })))) as object));
});

test("pièces à joindre : une pièce ajoutée à la main est à préparer ; un changement se voit", () => {
  assert.deepEqual(nouvellePiece("  Plan de situation "), { item: "Plan de situation", status: "a_preparer", note: "" });
  assert.equal(nouvellePiece("   "), null);
  const a = [{ item: "A", status: "a_preparer" as const, note: "" }];
  assert.equal(piecesChangees(a, [...a]), false);
  assert.equal(piecesChangees(a, []), true);
});
