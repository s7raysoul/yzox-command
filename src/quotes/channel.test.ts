import assert from "node:assert/strict";
import { test } from "node:test";
import { hasClientLink, hasLiveLink, isToSign, sentLabel } from "./channel";

const TODAY = "2026-11-01";
const HASH = "a".repeat(64);

test("canal : le client a un lien pour un envoi par e-mail ou par un lien", () => {
  assert.equal(hasClientLink({ sent_at: "2026-10-31T18:00:02Z", sent_channel: "email" }), true);
  assert.equal(hasClientLink({ sent_at: "2026-10-31T18:00:02Z", sent_channel: "lien" }), true);
  assert.equal(hasClientLink({ sent_at: "2026-10-31T18:00:02Z", sent_channel: "main_propre" }), false);
  assert.equal(hasClientLink({ sent_at: "2026-10-31T18:00:02Z", sent_channel: null }), false);
  assert.equal(hasClientLink({ sent_at: null, sent_channel: "email" }), false);
});

test("canal : libellé de l'envoi, les mêmes mots que la fiche du devis", () => {
  assert.equal(sentLabel({ sent_at: "2026-10-31T18:00:02Z", sent_channel: "email" }, TODAY), "Envoyé le 31 oct.");
  assert.equal(sentLabel({ sent_at: "2026-11-02T09:00:00Z", sent_channel: "lien" }, TODAY), "Lien de signature partagé le 2 nov.");
  assert.equal(sentLabel({ sent_at: "2026-10-31T18:00:02Z", sent_channel: "main_propre" }, TODAY), "Remis en main propre le 31 oct.");
  // Minuit passé à Zurich : le 1er novembre, écrit « 1er ».
  assert.equal(sentLabel({ sent_at: "2026-10-31T23:30:00Z", sent_channel: "email" }, TODAY), "Envoyé le 1er nov.");
  assert.equal(sentLabel({ sent_at: "2025-10-31T18:00:02Z", sent_channel: "email" }, TODAY), "Envoyé le 31 oct. 2025");
  assert.equal(sentLabel({ sent_at: null, sent_channel: null }, TODAY), null);
});

test("à signer : les cas de day_stakes (canal, jeton, version, échu, accepté)", () => {
  const base = {
    sent_at: "2026-10-31T18:00:02Z",
    sent_channel: "email",
    accept_token_hash: HASH,
    version: 0,
    sent_version: 0 as number | null,
    outcome: "devis",
    accepted_at: null as string | null,
    accepted_version: null as number | null,
    accept_until: "2026-11-30" as string | null,
  };
  assert.equal(isToSign(base, TODAY), true);
  assert.equal(isToSign({ ...base, sent_channel: "lien" }, TODAY), true);
  // FS 2026-001 : remis en main propre, sans lien.
  assert.equal(isToSign({ ...base, sent_channel: "main_propre", accept_token_hash: null }, TODAY), false);
  assert.equal(isToSign({ ...base, sent_channel: "main_propre" }, TODAY), false);
  // MS 2026-001 : envoyé par e-mail avant les liens d'acceptation (pas de jeton).
  assert.equal(isToSign({ ...base, accept_token_hash: null }, TODAY), false);
  // Empreinte non lue (page du navigateur) : le jeton n'est pas vérifié.
  const { accept_token_hash: _omitted, ...withoutHash } = base;
  void _omitted;
  assert.equal(isToSign(withoutHash, TODAY), true);
  assert.equal(isToSign({ ...base, accept_until: "2026-10-31" }, TODAY), false);
  assert.equal(isToSign({ ...base, accept_until: TODAY }, TODAY), true);
  // Sans fin de validité, la page du client n'ouvre pas le lien (usableQuote).
  assert.equal(isToSign({ ...base, accept_until: null }, TODAY), false);
  // Version modifiée depuis l'envoi, sans renvoi : le lien du client n'est plus valable.
  assert.equal(isToSign({ ...base, version: 1 }, TODAY), false);
  assert.equal(isToSign({ ...base, sent_version: null }, TODAY), false);
  assert.equal(isToSign({ ...base, accepted_at: "2026-11-01T00:15:01Z", accepted_version: 0 }, TODAY), false);
  // Signé en version 0, rouvert puis renvoyé en version 1 : le client peut signer la version 1.
  assert.equal(isToSign({ ...base, version: 1, sent_version: 1, accepted_at: "2026-10-30T10:00:00Z", accepted_version: 0 }, TODAY), true);
  assert.equal(isToSign({ ...base, outcome: "visite" }, TODAY), false);
  assert.equal(isToSign({ ...base, outcome: null }, TODAY), false);
  assert.equal(isToSign({ ...base, sent_at: null }, TODAY), false);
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
