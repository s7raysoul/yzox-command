import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseDesTaches } from "./adresse-des-taches";

// Adresse par laquelle une tâche de fond est lancée : celle du site chez l'hébergeur si elle est réglée, sinon l'adresse de
// l'application. L'appel porte le secret des tâches : il ne part que vers une adresse de l'application.

const APP = "https://www.exemple-app.ch";

/** Lance `f` sans rien écrire au journal (les refus s'y disent). */
function sansBruit<T>(f: () => T): T {
  const avant = console.error;
  console.error = () => {};
  try {
    return f();
  } finally {
    console.error = avant;
  }
}

test("sans TACHES_URL : APP_URL, sans barre finale, comme avant", () => {
  assert.equal(adresseDesTaches({ APP_URL: "https://mon-site.netlify.app" }), "https://mon-site.netlify.app");
  assert.equal(adresseDesTaches({ APP_URL: " https://mon-site.netlify.app// " }), "https://mon-site.netlify.app");
  assert.equal(adresseDesTaches({ APP_URL: APP, TACHES_URL: "" }), APP);
  assert.equal(adresseDesTaches({ APP_URL: APP, TACHES_URL: "   " }), APP);
});

test("en local (ni APP_URL ni TACHES_URL) : aucune adresse, la tâche tourne dans le serveur", () => {
  assert.equal(adresseDesTaches({}), undefined);
  assert.equal(adresseDesTaches({ APP_URL: "" }), undefined);
  // TACHES_URL seule, sans rien qui la reconnaisse comme adresse de l'application (ni APP_URL, ni APP_HOSTS, ni SITE_NAME) : refusée.
  assert.equal(sansBruit(() => adresseDesTaches({ TACHES_URL: "https://mon-site.netlify.app" })), undefined);
});

test("TACHES_URL passe d'abord quand c'est une adresse de l'application en https", () => {
  const env = { APP_URL: APP, APP_HOSTS: "exemple-app.ch,mon-site.netlify.app", NODE_ENV: "production" };
  assert.equal(adresseDesTaches({ ...env, TACHES_URL: "https://mon-site.netlify.app" }), "https://mon-site.netlify.app");
  assert.equal(adresseDesTaches({ ...env, TACHES_URL: " https://Mon-Site.netlify.app/ " }), "https://mon-site.netlify.app");
  assert.equal(adresseDesTaches({ ...env, TACHES_URL: "mon-site.netlify.app" }), "https://mon-site.netlify.app");
  assert.equal(adresseDesTaches({ ...env, TACHES_URL: "https://quelquun:secret@mon-site.netlify.app:8443/x" }), "https://mon-site.netlify.app");
  // Reconnue par le nom Netlify du site, sans être dans APP_HOSTS.
  assert.equal(adresseDesTaches({ APP_URL: APP, SITE_NAME: "mon-site", TACHES_URL: "https://mon-site.netlify.app" }), "https://mon-site.netlify.app");
});

test("TACHES_URL refusée : le secret des tâches ne part que vers une adresse de l'application, et le journal le dit", () => {
  const env = { APP_URL: APP, APP_HOSTS: "mon-site.netlify.app", SITE_NAME: "mon-site", NODE_ENV: "production" };
  const refusees = ["http://mon-site.netlify.app", "https://autre-site.netlify.app", "https://mon-site.netlify.app.evil.ch", "https://localhost", "https://[bad", '"https://mon-site.netlify.app"', "https://abc123--mon-site.netlify.app"];
  const erreurs: string[] = [];
  const avant = console.error;
  console.error = (...args: unknown[]) => void erreurs.push(args.join(" "));
  try {
    for (const refusee of refusees) assert.equal(adresseDesTaches({ ...env, TACHES_URL: refusee }), APP, refusee);
  } finally {
    console.error = avant;
  }
  assert.equal(erreurs.length, refusees.length);
  assert.ok(erreurs.every((e) => /TACHES_URL n'est pas retenue/.test(e)));
});
