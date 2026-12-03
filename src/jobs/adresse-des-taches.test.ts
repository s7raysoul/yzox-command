import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseDesTaches } from "./adresse-des-taches";

// Adresse par laquelle une tâche de fond est lancée : celle du site chez l'hébergeur si elle est réglée, sinon l'adresse de
// l'application. L'appel porte le secret des tâches : il ne part que vers une adresse de l'application.

const APP = "https://www.exemple-app.ch";

test("sans TACHES_URL : APP_URL, sans barre finale, comme avant", () => {
  assert.equal(adresseDesTaches({ APP_URL: "https://mon-site.netlify.app" }), "https://mon-site.netlify.app");
  assert.equal(adresseDesTaches({ APP_URL: " https://mon-site.netlify.app// " }), "https://mon-site.netlify.app");
  assert.equal(adresseDesTaches({ APP_URL: APP, TACHES_URL: "" }), APP);
  assert.equal(adresseDesTaches({ APP_URL: APP, TACHES_URL: "   " }), APP);
});

test("en local (ni APP_URL ni TACHES_URL) : aucune adresse, la tâche tourne dans le serveur", () => {
  assert.equal(adresseDesTaches({}), undefined);
  assert.equal(adresseDesTaches({ APP_URL: "" }), undefined);
  // TACHES_URL seule ne suffit pas : sans APP_URL, rien ne dit qu'elle est à l'application.
  assert.equal(adresseDesTaches({ TACHES_URL: "https://mon-site.netlify.app" }), undefined);
});

test("TACHES_URL passe d'abord quand c'est une adresse de l'application en https", () => {
  const env = { APP_URL: APP, APP_HOSTS: "exemple-app.ch,mon-site.netlify.app", NODE_ENV: "production" };
  assert.equal(adresseDesTaches({ ...env, TACHES_URL: "https://mon-site.netlify.app" }), "https://mon-site.netlify.app");
  assert.equal(adresseDesTaches({ ...env, TACHES_URL: " https://Mon-Site.netlify.app/ " }), "https://mon-site.netlify.app");
  // Reconnue par le nom Netlify du site, sans être dans APP_HOSTS.
  assert.equal(adresseDesTaches({ APP_URL: APP, SITE_NAME: "mon-site", TACHES_URL: "https://mon-site.netlify.app" }), "https://mon-site.netlify.app");
});

test("TACHES_URL refusée : le secret des tâches ne part que vers une adresse de l'application", () => {
  const env = { APP_URL: APP, APP_HOSTS: "mon-site.netlify.app", NODE_ENV: "production" };
  for (const refusee of ["http://mon-site.netlify.app", "mon-site.netlify.app", "https://autre-site.netlify.app", "https://mon-site.netlify.app.evil.ch", "https://localhost", "https://[bad"]) {
    assert.equal(adresseDesTaches({ ...env, TACHES_URL: refusee }), APP, refusee);
  }
});
