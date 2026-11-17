import assert from "node:assert/strict";
import { test } from "node:test";
import { momentDeLErreur } from "./send";

// Le moment d'une erreur d'envoi (lot 4) : « avant », rien n'a pu partir ; « incertain », le serveur a peut-être reçu l'e-mail.
// Les codes sont ceux de nodemailer (smtp-connection).

const erreur = (code: string | undefined, message: string) => Object.assign(new Error(message), code ? { code } : {});

test("avant : identification, destinataire ou message refusés, chiffrement, serveur introuvable ou injoignable", () => {
  assert.equal(momentDeLErreur(erreur("EAUTH", "Invalid login: 535 Authentication failed")), "avant");
  assert.equal(momentDeLErreur(erreur("EENVELOPE", "Can't send mail - all recipients were rejected: 550")), "avant");
  assert.equal(momentDeLErreur(erreur("EENVELOPE", "Data command failed: 554")), "avant");
  assert.equal(momentDeLErreur(erreur("EMESSAGE", "Message failed: 552 Message size exceeds")), "avant");
  assert.equal(momentDeLErreur(erreur("ETLS", "Error initiating TLS")), "avant");
  assert.equal(momentDeLErreur(erreur("EDNS", "getaddrinfo ENOTFOUND mail.example.invalid")), "avant");
  assert.equal(momentDeLErreur(erreur("ETIMEDOUT", "Connection timeout")), "avant");
  assert.equal(momentDeLErreur(erreur("ETIMEDOUT", "Greeting never received")), "avant");
  assert.equal(momentDeLErreur(erreur("ESOCKET", "connect ECONNREFUSED 127.0.0.1:465")), "avant");
});

test("incertain : connexion coupée ou réponse de travers en route, et toute erreur qu'on ne sait pas classer", () => {
  assert.equal(momentDeLErreur(erreur("ECONNECTION", "Connection closed unexpectedly")), "incertain");
  assert.equal(momentDeLErreur(erreur("ESOCKET", "read ECONNRESET")), "incertain");
  assert.equal(momentDeLErreur(erreur("ETIMEDOUT", "Timeout")), "incertain");
  assert.equal(momentDeLErreur(erreur("EPROTOCOL", "Invalid greeting")), "incertain");
  assert.equal(momentDeLErreur(erreur("ESTREAM", "stream error")), "incertain");
  assert.equal(momentDeLErreur(erreur(undefined, "quelque chose")), "incertain");
  assert.equal(momentDeLErreur(null), "incertain");
});

test("STARTTLS exigé mais refusé par le serveur (ETLS) : « avant », aucun mot de passe n'est parti", () => {
  assert.equal(momentDeLErreur(erreur("ETLS", "Error upgrading connection with STARTTLS: 502 5.5.1 STARTTLS non proposé")), "avant");
});

// Essai contre un faux serveur local qui accepte STARTTLS puis échoue (preuves : sonde-tls-2.mts) : aucun mot de passe n'est
// parti, mais nodemailer rend ESOCKET sans dire à quel moment ; une erreur de certificat ou de TLS n'est pas propre à la mise en
// route (une renégociation peut en donner une en plein envoi), d'où « incertain », par prudence.
test("STARTTLS accepté puis en échec (ESOCKET) : « incertain », par prudence", () => {
  assert.equal(momentDeLErreur(erreur("ESOCKET", "self-signed certificate; if the root CA is installed locally, try running Node.js with --use-system-ca")), "incertain");
  assert.equal(momentDeLErreur(erreur("ESOCKET", "error:0A00010B:SSL routines:tls_validate_record_header:wrong version number")), "incertain");
  assert.equal(momentDeLErreur(erreur("ESOCKET", "read ECONNRESET")), "incertain");
});
