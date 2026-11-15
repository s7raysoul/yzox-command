import assert from "node:assert/strict";
import { test } from "node:test";
import { reglagesTransport } from "./send";

// Les réglages du transport, figés : aucun délai de silence (il couperait l'attente du « 250 OK » après le message, et un
// e-mail parti serait dit « impossible », puis renvoyé). Seules la connexion et l'accueil du serveur sont bornés.

test("transport : connexion 15 s, accueil 10 s, aucun délai de silence ; SSL sur le port 465", () => {
  const r = reglagesTransport({ smtp_host: "smtp.example.invalid", smtp_port: 465, smtp_user: "boite@example.invalid" }, "secret-essai");
  assert.deepEqual(r, {
    host: "smtp.example.invalid",
    port: 465,
    secure: true,
    auth: { user: "boite@example.invalid", pass: "secret-essai" },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
  });
  assert.equal("socketTimeout" in r, false, "jamais de délai entre la fin du message et la réponse du serveur");
  assert.equal(reglagesTransport({ smtp_host: "h", smtp_port: 587, smtp_user: "u" }, "p").secure, false);
});
