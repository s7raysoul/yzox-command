import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { SERVEUR_INTERDIT, SERVEUR_INTROUVABLE, phraseDEchecDeConnexion, portValide, refusDuServeurDEnvoi } from "./serveur-envoi";

// Réglages d'envoi d'e-mails : port borné, serveur public seulement, erreur dite simplement. Résolution DNS en doublure :
// aucune requête réelle.

const resout = (...adresses: string[]) => async () => adresses.map((address) => ({ address }));

test("le port : un entier de 1 à 65535", () => {
  for (const p of [1, 25, 465, 587, 65535]) assert.equal(portValide(p), true, String(p));
  for (const p of [0, -1, 65536, 99999, 1.5, Number.NaN]) assert.equal(portValide(p), false, String(p));
});

test("un vrai serveur d'envoi (nom public, adresses publiques) passe", async () => {
  assert.equal(await refusDuServeurDEnvoi("mail.infomaniak.com", resout("83.166.143.40")), null);
  assert.equal(await refusDuServeurDEnvoi("Smtp.Office365.com.", resout("52.97.1.2", "2603:1026:c06::2")), null);
});

test("une adresse IP, un nom interne ou local, un nom qui mène au réseau interne : refusés", async () => {
  for (const h of ["127.0.0.1", "10.0.0.5", "[::1]", "localhost", "mail.local", "smtp.internal", "intranet", "mail.example.com:25", "mail.example.com/x", "a b.com", ""]) {
    assert.equal(await refusDuServeurDEnvoi(h, resout("83.166.143.40")), SERVEUR_INTERDIT, h);
  }
  assert.equal(await refusDuServeurDEnvoi("piege.example.com", resout("83.166.143.40", "192.168.1.1")), SERVEUR_INTERDIT);
  assert.equal(await refusDuServeurDEnvoi("piege.example.com", resout("169.254.169.254")), SERVEUR_INTERDIT);
  assert.equal(await refusDuServeurDEnvoi("piege.example.com", resout("::ffff:127.0.0.1")), SERVEUR_INTERDIT);
});

test("un nom qui ne résout pas : introuvable", async () => {
  assert.equal(await refusDuServeurDEnvoi("inconnu.example.com", async () => Promise.reject(Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }))), SERVEUR_INTROUVABLE);
  assert.equal(await refusDuServeurDEnvoi("vide.example.com", resout()), SERVEUR_INTROUVABLE);
});

test("l'échec de la connexion se dit sans détail du réseau", () => {
  const brute = Object.assign(new Error("connect ECONNREFUSED 10.1.2.3:25"), { code: "ECONNECTION" });
  const phrase = phraseDEchecDeConnexion(brute);
  assert.doesNotMatch(phrase, /10\.1\.2\.3|ECONN|connect/);
  assert.match(phrase, /ne répond pas/);
  assert.match(phraseDEchecDeConnexion(Object.assign(new Error("Invalid login: 535 5.7.8 x@y"), { code: "EAUTH" })), /mot de passe est refusé/);
  assert.match(phraseDEchecDeConnexion(new Error("autre")), /vérifiez le serveur, le port/);
});

test("l'action des réglages borne le port, contrôle le serveur et ne renvoie plus l'erreur brute", () => {
  const source = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/mail-actions.ts"), "utf8");
  assert.match(source, /portValide\(port\)/);
  assert.match(source, /refusDuServeurDEnvoi\(host\)/);
  assert.match(source, /phraseDEchecDeConnexion\(e\)/);
  assert.doesNotMatch(source, /\$\{\(e as Error\)\.message\}/);
});
