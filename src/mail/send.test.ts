import assert from "node:assert/strict";
import { test } from "node:test";
import { reglagesTransport } from "./send";

// Les réglages du transport, figés : les mêmes qu'avant le lot 3 (seule la connexion est bornée, à 15 s). Aucun délai de
// silence (il couperait l'attente du « 250 OK » après le message, et un e-mail parti serait dit « impossible », puis renvoyé),
// aucun délai d'accueil à part (depuis nodemailer 10.1, l'accueil du serveur tient dans les 15 s de la connexion).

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
  assert.equal("greetingTimeout" in r, false, "pas de délai d'accueil à part : l'accueil tient dans les 15 s de la connexion");
  assert.equal(reglagesTransport({ smtp_host: "h", smtp_port: 587, smtp_user: "u" }, "p").secure, false);
});

test("transport : hors du port 465, STARTTLS exigé (le mot de passe ne part jamais en clair) ; rien ne change sur le 465", () => {
  for (const port of [587, 25, 2525]) {
    const r = reglagesTransport({ smtp_host: "smtp.example.invalid", smtp_port: port, smtp_user: "u@example.invalid" }, "p");
    assert.equal(r.secure, false, `port ${port}`);
    assert.equal((r as { requireTLS?: boolean }).requireTLS, true, `port ${port} : STARTTLS exigé`);
    assert.equal("ignoreTLS" in r, false);
  }
  assert.equal("requireTLS" in reglagesTransport({ smtp_host: "mail.infomaniak.com", smtp_port: 465, smtp_user: "u" }, "p"), false);
});

// Adresse refusée par le serveur d'envoi (accord du patron du 16.11.2026) : jamais noté parti, jamais d'adresse dans l'erreur.
test("adresse refusée : le destinataire refusé, même avec la copie cachée acceptée, donne une erreur « avant » et la phrase pour le patron", async () => {
  const { ADRESSE_REFUSEE, adresseRefusee, erreurDEnvoi } = await import("./send");
  assert.equal(adresseRefusee(["Bureau@Example.invalid"], "bureau@example.invalid"), true, "casse et blancs indifférents");
  assert.equal(adresseRefusee([{ address: "bureau@example.invalid" }], " bureau@example.invalid "), true);
  assert.equal(adresseRefusee(["boite@example.invalid"], "bureau@example.invalid"), false, "seule la copie cachée refusée");
  assert.equal(adresseRefusee(undefined, "bureau@example.invalid"), false);
  // Tous refusés : nodemailer lève EENVELOPE avec la liste.
  const tous = Object.assign(new Error("Can't send mail - all recipients were rejected: 550 5.1.1 <bureau@example.invalid>: Recipient address rejected"), {
    code: "EENVELOPE",
    rejected: ["bureau@example.invalid"],
  });
  const e = erreurDEnvoi(tous, "bureau@example.invalid") as Error & { moment?: string; adresseRefusee?: boolean };
  assert.deepEqual([e.message, e.moment, e.adresseRefusee], [ADRESSE_REFUSEE, "avant", true]);
  assert.equal(ADRESSE_REFUSEE, "L'e-mail n'est pas parti : l'adresse a été refusée.");
  // Domaine avec accent : l'enveloppe le porte en punycode.
  assert.equal(adresseRefusee(["bureau@xn--mller-kva.ch"], "Bureau@Müller.ch"), true);
  assert.equal(adresseRefusee(["<bureau@example.invalid>"], "bureau@example.invalid"), true);
});

test("erreur d'envoi : toute adresse e-mail du texte du serveur est remplacée par « [adresse] » ; le moment ne change pas", async () => {
  const { erreurDEnvoi, masquerAdresses } = await import("./send");
  assert.equal(masquerAdresses("550 5.7.1 <bureau@example.invalid>: refused for boite@example.invalid (x)"), "550 5.7.1 <[adresse]>: refused for [adresse] (x)");
  const coupe = Object.assign(new Error("Connection closed by bureau@example.invalid"), { code: "ECONNECTION", response: "421 <bureau@example.invalid> busy" });
  const e = erreurDEnvoi(coupe, "autre@example.invalid") as Error & { moment?: string; response?: string };
  assert.deepEqual([e.message, e.response, e.moment], ["Connection closed by [adresse]", "421 <[adresse]> busy", "incertain"]);
  const auth = erreurDEnvoi(Object.assign(new Error("Invalid login: 535 boite@example.invalid"), { code: "EAUTH" }), "x@example.invalid") as Error & { moment?: string };
  assert.deepEqual([auth.message, auth.moment], ["Invalid login: 535 [adresse]", "avant"]);
});
