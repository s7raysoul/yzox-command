import assert from "node:assert/strict";
import { test } from "node:test";
import { hasClientLink, hasLiveLink } from "./channel";

const TODAY = "2026-11-01";
const HASH = "a".repeat(64);

test("canal : le client a un lien pour un envoi par e-mail ou par un lien", () => {
  assert.equal(hasClientLink({ sent_at: "2026-10-31T18:00:02Z", sent_channel: "email" }), true);
  assert.equal(hasClientLink({ sent_at: "2026-10-31T18:00:02Z", sent_channel: "lien" }), true);
  assert.equal(hasClientLink({ sent_at: "2026-10-31T18:00:02Z", sent_channel: "main_propre" }), false);
  assert.equal(hasClientLink({ sent_at: "2026-10-31T18:00:02Z", sent_channel: null }), false);
  assert.equal(hasClientLink({ sent_at: null, sent_channel: "email" }), false);
});

test("lien encore valable : un nouveau partage le remplacerait", () => {
  const base = {
    sent_at: "2026-11-01T12:00:00Z",
    sent_channel: "lien",
    accept_token_hash: HASH as string | null,
    version: 0,
    sent_version: 0 as number | null,
    outcome: "devis" as string | null,
    accept_until: "2026-11-30" as string | null,
  };
  assert.equal(hasLiveLink(base, TODAY), true);
  assert.equal(hasLiveLink({ ...base, sent_channel: "email" }, TODAY), true);
  // Suivi à une autre étape (« Visite »), toujours signable par le client.
  assert.equal(hasLiveLink({ ...base, outcome: "visite" }, TODAY), true);
  assert.equal(hasLiveLink({ ...base, outcome: null }, TODAY), true);
  // Jamais envoyé, remis en main propre, sans jeton, modifié depuis, classé « Perdu », échu ou sans validité : rien à remplacer.
  assert.equal(hasLiveLink({ ...base, sent_at: null }, TODAY), false);
  assert.equal(hasLiveLink({ ...base, sent_channel: "main_propre" }, TODAY), false);
  assert.equal(hasLiveLink({ ...base, accept_token_hash: null }, TODAY), false);
  assert.equal(hasLiveLink({ ...base, version: 1 }, TODAY), false);
  assert.equal(hasLiveLink({ ...base, outcome: "perdu" }, TODAY), false);
  assert.equal(hasLiveLink({ ...base, accept_until: "2026-10-31" }, TODAY), false);
  assert.equal(hasLiveLink({ ...base, accept_until: null }, TODAY), false);
  assert.equal(hasLiveLink({ ...base, accept_until: TODAY }, TODAY), true);
});
