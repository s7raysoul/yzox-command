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

test("relecture, pièces : seul ce que le patron change est contrôlé ; une liste déjà longue, une pièce d'avant trop longue ne bloquent rien", () => {
  const longue = { item: "x".repeat(400), status: "a_preparer" as const, note: "" };
  const espaces = { item: "Attestation   AVS", status: "dans_le_profil" as const, note: " gardée " };
  const existantes = [longue, espaces, ...Array.from({ length: 45 }, (_, i) => ({ item: `Pièce ${i}`, status: "a_verifier" as const, note: "" }))];
  // Retirer une pièce d'une liste de 47 : passe ; les autres restent exactement telles quelles (espaces compris).
  const sans = lirePieces(JSON.stringify(existantes.slice(0, -1)), existantes);
  assert.ok(sans && "pieces" in sans);
  assert.equal(sans.pieces.length, 46);
  assert.deepEqual(sans.pieces[0], longue);
  assert.deepEqual(sans.pieces[1], espaces);
  // En ajouter une à une liste déjà au-delà de 40 : refusé (elle ne grandit plus).
  assert.deepEqual(lirePieces(JSON.stringify([...existantes, { item: "Nouvelle", status: "a_preparer", note: "" }]), existantes), { error: "Pas plus de 40 pièces à joindre." });
  // Une pièce nouvelle (ou changée) est contrôlée et mise au propre.
  assert.deepEqual(lirePieces(JSON.stringify([{ item: "  Plan   de situation ", status: "a_preparer", note: "" }]), []), { pieces: [{ item: "Plan de situation", status: "a_preparer", note: "" }] });
  assert.deepEqual(lirePieces(JSON.stringify([{ item: "y".repeat(301), status: "a_preparer", note: "" }]), []), { error: "Le nom d'une pièce est trop long (300 caractères au plus)." });
});
