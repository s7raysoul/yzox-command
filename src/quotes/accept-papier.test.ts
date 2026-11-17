import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCEPT_LINK_INVALID, usableQuote, type TokenQuote } from "./accept";
import { phraseDuRefus } from "./refus-de-la-base";

// Ce que la base a changé en 20261117230000, côté code : le lien d'un devis signé sur papier ne s'ouvre plus pour signer,
// et un envoi sans aucun poste (hors options) a sa phrase (YZ018). Aucune donnée réelle.

const devis = (plus: Record<string, unknown> = {}) =>
  ({
    id: "q1", company_id: "c1", status: "done", version: 2, sent_at: "2026-11-10T10:00:00Z", sent_version: 2, sent_channel: "email",
    signed_on_paper_on: null, outcome: "devis", accept_until: "2099-12-31", accepted_at: null, accepted_version: null, companies: { name: "(Essai) SA" }, ...plus,
  }) as unknown as TokenQuote;

test("lien d'un devis signé sur papier : il ne s'ouvre plus pour signer, le client lit « Ce lien n'est plus valable »", () => {
  assert.ok(usableQuote(devis()));
  assert.equal(usableQuote(devis({ signed_on_paper_on: "2026-11-15", outcome: "gagne" })), null);
  // Devis pas prêt (lecture de plans joints en cours) : pareil.
  assert.equal(usableQuote(devis({ status: "processing" })), null);
  assert.equal(ACCEPT_LINK_INVALID, "Ce lien n'est plus valable : contactez l'entreprise qui vous a envoyé le devis.");
});

test("YZ018, un envoi sans aucun poste hors options : sa phrase, jamais le code", () => {
  assert.equal(phraseDuRefus({ code: "YZ018" }), "Ce devis n'a encore aucun poste : ajoutez au moins un poste avant de l'envoyer. Rien n'est parti.");
});
