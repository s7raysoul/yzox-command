import assert from "node:assert/strict";
import { test } from "node:test";
import { jamaisTouchee, REECRITE } from "./reecriture";

// « Jamais touchée » (décision du patron du 16.11.2026) : dans le doute, non.

const LE = "2026-11-10T06:00:00.123456+00:00";
const lettre = { status: "brouillon", created_at: LE, updated_at: LE, content: { email_body: "[Essai]" }, sent_at: null, repris_de_la_carte: [] };

test("jamais touchée : date d'enregistrement exactement celle de la création, brouillon, rien de fait, ancienne consigne", () => {
  assert.equal(jamaisTouchee(lettre), true);
  // Base d'avant le lot 4 (colonnes absentes) : comme vides.
  assert.equal(jamaisTouchee({ status: "brouillon", created_at: LE, updated_at: LE, content: { cover_letter: "x" } }), true);
  assert.equal(jamaisTouchee({ ...lettre, updated_at: "2026-11-10T06:00:00.123457+00:00" }), false, "au millionième près");
  assert.equal(jamaisTouchee({ ...lettre, created_at: "" , updated_at: "" }), false);
  assert.equal(jamaisTouchee({ ...lettre, group_member: true }), false);
  assert.equal(jamaisTouchee({ ...lettre, contact_id: "m1" }), false);
  assert.equal(jamaisTouchee({ ...lettre, next_action_on: "2026-11-20" }), false);
  assert.equal(jamaisTouchee({ ...lettre, repris_de_la_carte: null }), true);
  assert.equal(jamaisTouchee({ ...lettre, content: null }), false);
  assert.equal(jamaisTouchee({ ...lettre, content: { aide_memoire: null } }), false, "déjà écrite avec la consigne actuelle");
  assert.equal(REECRITE, "Réécrite avec la nouvelle mise en forme");
});
