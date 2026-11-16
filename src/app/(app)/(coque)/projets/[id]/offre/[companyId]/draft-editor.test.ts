import assert from "node:assert/strict";
import { test } from "node:test";
import { texteDuFormulaire } from "./draft-editor";

// Ancien éditeur (lot 4) : quand la lettre a changé ailleurs, le texte tapé est gardé tel que le formulaire l'a envoyé.

test("le texte tapé est repris du formulaire envoyé, dans l'ordre, sans les champs vides", () => {
  const f = new FormData();
  f.set("statut_lu", "brouillon");
  f.set("email_subject", " [Essai] Objet ");
  f.set("email_body", "[Essai] Corps tapé à la main");
  f.set("cover_letter", "");
  f.set("questions", "[Essai] Question 1\n[Essai] Question 2");
  assert.equal(texteDuFormulaire(f), "[Essai] Objet\n\n[Essai] Corps tapé à la main\n\n[Essai] Question 1\n[Essai] Question 2");
});
