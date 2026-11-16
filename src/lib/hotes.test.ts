import assert from "node:assert/strict";
import { test } from "node:test";
import { espaceDeLHote, estHoteDeLApplication, hoteDeLaRequete, hoteDUneAdresse, nomDHote } from "./hotes";

test("nom d'hôte : minuscules, sans port ni point final, première valeur d'une liste", () => {
  assert.equal(nomDHote("Devis.Exemple.CH:443"), "devis.exemple.ch");
  assert.equal(nomDHote("devis.exemple.ch., proxy.interne"), "devis.exemple.ch");
  assert.equal(nomDHote("[::1]:3000"), "[::1]");
  for (const vide of [null, undefined, "", " ", ",x"]) assert.equal(nomDHote(vide), null, String(vide));
  assert.equal(hoteDUneAdresse("https://app.exemple.ch/"), "app.exemple.ch");
  assert.equal(hoteDUneAdresse("app.exemple.ch"), "app.exemple.ch");
  assert.equal(hoteDUneAdresse("http://[bad"), null);
});

test("hôte de la requête : x-forwarded-host d'abord (comme Next pour les actions serveur), sinon host", () => {
  assert.equal(hoteDeLaRequete(new Headers({ host: "localhost:3000", "x-forwarded-host": "devis.exemple.ch" })), "devis.exemple.ch");
  assert.equal(hoteDeLaRequete(new Headers({ host: "devis.exemple.ch" })), "devis.exemple.ch");
  assert.equal(hoteDeLaRequete(new Headers({ host: "devis.exemple.ch", "x-forwarded-host": "" })), "devis.exemple.ch");
  assert.equal(hoteDeLaRequete(new Headers()), null);
});

test("hôtes de l'application : APP_URL, localhost, *.netlify.app, APP_HOSTS ; jamais un domaine d'entreprise", () => {
  const env = { APP_URL: "https://app.exemple.ch", APP_HOSTS: "erigo.exemple.ch,  https://autre.exemple.ch/ " };
  for (const hote of ["app.exemple.ch", "localhost", "127.0.0.1", "[::1]", "site.netlify.app", "deploy-preview-3--site.netlify.app", "erigo.exemple.ch", "autre.exemple.ch"]) {
    assert.equal(estHoteDeLApplication(hote, env), true, hote);
  }
  for (const hote of ["devis.exemple.ch", "netlify.app", "app.exemple.ch.evil.ch", "exemple.ch", "netlify.app.evil.ch"]) {
    assert.equal(estHoteDeLApplication(hote, env), false, hote);
  }
});

test("espace : sans APP_URL (ou illisible), tout hôte est l'application ; sinon tout hôte inconnu est un hôte client", () => {
  assert.deepEqual(espaceDeLHote("devis.exemple.ch", {}), { type: "application" });
  assert.deepEqual(espaceDeLHote("devis.exemple.ch", { APP_URL: "" }), { type: "application" });
  assert.deepEqual(espaceDeLHote("devis.exemple.ch", { APP_URL: "http://[bad" }), { type: "application" });
  const env = { APP_URL: "https://app.exemple.ch" };
  assert.deepEqual(espaceDeLHote("devis.exemple.ch", env), { type: "client", hote: "devis.exemple.ch" });
  assert.deepEqual(espaceDeLHote("app.exemple.ch", env), { type: "application" });
  assert.deepEqual(espaceDeLHote(null, env), { type: "application" });
});
