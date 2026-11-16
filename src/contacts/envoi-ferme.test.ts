import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Anciens messages communs (lot 4) : l'envoi direct est fermé ; ils partent par la messagerie, la poste ou le téléphone.

test("plus aucun envoi d'e-mail depuis src/contacts/send.ts : l'envoi direct d'un message commun est refusé", async () => {
  const source = readFileSync("src/contacts/send.ts", "utf8");
  assert.match(source, /if \(via === "app"\) return \{ error: ENVOI_DIRECT_FERME \};/);
  assert.doesNotMatch(source, /sendCompanyEmail|@\/mail\/send/, "aucun transport d'e-mail");
  const { ENVOI_DIRECT_FERME } = await import("./send");
  assert.match(ENVOI_DIRECT_FERME, /ouvrez le message dans votre messagerie/);
});
