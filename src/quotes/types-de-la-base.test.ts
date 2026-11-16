import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Les types de la base sont ceux qu'elle a générés (migrations 20261117200000, 210000, 220000), plus aucune forme écrite à
// la main : chaque forme dont les devis dépendent y est.

test("types générés : les formes des devis (verrou, réservation, carnet, réponses, abandon) sont celles de la base", () => {
  const types = readFileSync(join(process.cwd(), "src/lib/database.types.ts"), "utf8");
  for (const forme of ['"quote_send_reservations": {', '"clients": {', '"quote_message_replies": {', '"quote_envois": {', '"reserver_envoi_devis":', '"devis_prix_manquants":']) {
    assert.ok(types.includes(forme), forme);
  }
  for (const colonne of ['"lost_reason": string | null', '"copied_from": string | null', '"client_id": string | null', '"discount_kind": string | null', '"intro_text": string | null']) {
    assert.ok(types.includes(colonne), colonne);
  }
});
