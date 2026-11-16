import assert from "node:assert/strict";
import { test } from "node:test";
import { reglagesTransport } from "./send";

// Les réglages du transport, figés. Le mot de passe ne part jamais sans chiffrement : SSL sur le port 465 (rien ne change pour
// Infomaniak), STARTTLS exigé sur les autres ports. Aucun délai d'accueil ni de silence à part : seule la connexion est bornée.

test("transport : port 465 (Infomaniak), SSL dès la connexion, les mêmes réglages qu'avant", () => {
  assert.deepEqual(reglagesTransport({ smtp_host: "mail.infomaniak.com", smtp_port: 465, smtp_user: "boite@example.invalid" }, "secret-essai"), {
    host: "mail.infomaniak.com",
    port: 465,
    secure: true,
    auth: { user: "boite@example.invalid", pass: "secret-essai" },
    connectionTimeout: 15_000,
  });
});

test("transport : tout autre port exige STARTTLS (jamais d'identification en clair)", () => {
  for (const port of [587, 25, 2525]) {
    const r = reglagesTransport({ smtp_host: "smtp.example.invalid", smtp_port: port, smtp_user: "u@example.invalid" }, "p");
    assert.equal(r.secure, false, `port ${port}`);
    assert.equal((r as { requireTLS?: boolean }).requireTLS, true, `port ${port} : STARTTLS exigé`);
    assert.equal("ignoreTLS" in r, false);
  }
  const r = reglagesTransport({ smtp_host: "h", smtp_port: 465, smtp_user: "u" }, "p");
  assert.equal("socketTimeout" in r || "greetingTimeout" in r, false, "aucun délai de silence ni d'accueil à part");
});
