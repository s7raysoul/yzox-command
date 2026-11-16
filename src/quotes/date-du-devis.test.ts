import assert from "node:assert/strict";
import { test } from "node:test";
import { dateDuDevis } from "./date-du-devis";

const maintenant = new Date("2026-11-17T09:00:00Z");

test("date du devis : pas encore parti, la date d'aujourd'hui (jamais celle de la création)", () => {
  assert.equal(dateDuDevis({ version: 2, sent_at: null, sent_version: null }, maintenant).toISOString(), maintenant.toISOString());
});

test("date du devis : cette version est partie (e-mail, lien ou main propre), le jour de l'envoi", () => {
  assert.equal(dateDuDevis({ version: 3, sent_at: "2026-11-02T15:30:00Z", sent_version: 3 }, maintenant).toISOString(), "2026-11-02T15:30:00.000Z");
});

test("date du devis : modifié depuis l'envoi, la nouvelle version partira aujourd'hui", () => {
  assert.equal(dateDuDevis({ version: 4, sent_at: "2026-11-02T15:30:00Z", sent_version: 3 }, maintenant).toISOString(), maintenant.toISOString());
});
