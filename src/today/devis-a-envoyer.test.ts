import assert from "node:assert/strict";
import { test } from "node:test";
import { refusDevisAEnvoyer } from "./devis-a-envoyer";

test("plus tard / abandonner : seulement un devis prêt, jamais envoyé, pas encore classé", () => {
  assert.equal(refusDevisAEnvoyer({ status: "done", sent_at: null, outcome: null }), null);
  assert.equal(refusDevisAEnvoyer({ status: "done", sent_at: null, outcome: "devis" }), null);
  assert.equal(refusDevisAEnvoyer(null), "Devis introuvable.");
  assert.equal(refusDevisAEnvoyer({ status: "processing", sent_at: null, outcome: null }), "Ce devis a déjà été envoyé ou n'est pas prêt.");
  assert.equal(refusDevisAEnvoyer({ status: "done", sent_at: "2026-11-02T10:00:00Z", outcome: "devis" }), "Ce devis a déjà été envoyé ou n'est pas prêt.");
  assert.equal(refusDevisAEnvoyer({ status: "done", sent_at: null, outcome: "perdu" }), "Ce devis est déjà classé.");
});
