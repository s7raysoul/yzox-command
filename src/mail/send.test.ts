import assert from "node:assert/strict";
import { test } from "node:test";
import { reglagesTransport } from "./send";

// Les réglages du transport, figés : les mêmes qu'avant le lot 3 (seule la connexion est bornée, à 15 s). Aucun délai de
// silence (il couperait l'attente du « 250 OK » après le message, et un e-mail parti serait dit « impossible », puis renvoyé),
// aucun délai d'accueil (un serveur lent à répondre ferait échouer un envoi qui passe aujourd'hui).

test("transport : les réglages d'avant le lot, connexion 15 s, ni délai d'accueil ni délai de silence ; SSL sur le port 465", () => {
  const r = reglagesTransport({ smtp_host: "smtp.example.invalid", smtp_port: 465, smtp_user: "boite@example.invalid" }, "secret-essai");
  assert.deepEqual(r, {
    host: "smtp.example.invalid",
    port: 465,
    secure: true,
    auth: { user: "boite@example.invalid", pass: "secret-essai" },
    connectionTimeout: 15_000,
  });
  assert.equal("socketTimeout" in r, false, "jamais de délai entre la fin du message et la réponse du serveur");
  assert.equal("greetingTimeout" in r, false, "l'accueil du serveur attend comme avant");
  assert.equal(reglagesTransport({ smtp_host: "h", smtp_port: 587, smtp_user: "u" }, "p").secure, false);
});
