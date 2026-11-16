import assert from "node:assert/strict";
import { test } from "node:test";
import { espaceDesEntetes, estHoteDeLApplication, hoteDUneAdresse, hotesDeLaRequete, hoteUnique, nomDHote } from "./hotes";

const PROD = { APP_URL: "https://app.exemple.ch", SITE_NAME: "yzox-command", NODE_ENV: "production" };

test("nom d'hôte : lu strictement (minuscules, port et point final retirés), sinon null", () => {
  assert.equal(nomDHote("Devis.Exemple.CH:443"), "devis.exemple.ch");
  assert.equal(nomDHote(" devis.exemple.ch. "), "devis.exemple.ch");
  assert.equal(nomDHote("[::1]:3000"), "[::1]");
  for (const douteux of [null, undefined, "", " ", "devis exemple.ch", "devis..exemple.ch", ".exemple.ch", "user@exemple.ch", "exemple.ch/x", "exemple.ch:abc", "-x.ch"]) {
    assert.equal(nomDHote(douteux), null, String(douteux));
  }
  assert.equal(hoteDUneAdresse("https://app.exemple.ch/"), "app.exemple.ch");
  assert.equal(hoteDUneAdresse("app.exemple.ch"), "app.exemple.ch");
  assert.equal(hoteDUneAdresse("http://[bad"), null);
});

test("hôtes de la requête : host et chaque valeur de x-forwarded-host ; une valeur vide ou illisible : doute (null)", () => {
  assert.deepEqual(hotesDeLaRequete(new Headers({ host: "devis.b.ch", "x-forwarded-host": "devis.b.ch" })), ["devis.b.ch"]);
  assert.deepEqual(hotesDeLaRequete(new Headers({ host: "devis.b.ch", "x-forwarded-host": "app.exemple.ch, devis.b.ch" })), ["devis.b.ch", "app.exemple.ch"]);
  for (const xfh of ["", " ", "devis.b.ch,", ",devis.b.ch", "devis b.ch"]) {
    assert.equal(hotesDeLaRequete(new Headers({ host: "devis.b.ch", "x-forwarded-host": xfh })), null, JSON.stringify(xfh));
  }
  assert.equal(hotesDeLaRequete(new Headers()), null);
  assert.equal(hoteUnique(new Headers({ host: "devis.b.ch", "x-forwarded-host": "Devis.B.ch:443" })), "devis.b.ch");
  assert.equal(hoteUnique(new Headers({ host: "yzox-command.netlify.app", "x-forwarded-host": "devis.b.ch" })), null);
});

test("hôtes de l'application : APP_URL, le site Netlify et ses aperçus (SITE_NAME), APP_HOSTS ; localhost hors production seulement", () => {
  const env = { ...PROD, APP_HOSTS: "erigo.exemple.ch,  https://autre.exemple.ch/ " };
  for (const hote of ["app.exemple.ch", "yzox-command.netlify.app", "deploy-preview-12--yzox-command.netlify.app", "main--yzox-command.netlify.app", "erigo.exemple.ch", "autre.exemple.ch"]) {
    assert.equal(estHoteDeLApplication(hote, env), true, hote);
  }
  for (const hote of ["devis.b.ch", "foo.netlify.app", "netlify.app", "yzox-command.netlify.app.evil.ch", "x.y--yzox-command.netlify.app", "--yzox-command.netlify.app", "localhost", "127.0.0.1", "[::1]"]) {
    assert.equal(estHoteDeLApplication(hote, env), false, hote);
  }
  // Sans SITE_NAME, aucune adresse *.netlify.app n'est à l'application.
  assert.equal(estHoteDeLApplication("yzox-command.netlify.app", { APP_URL: PROD.APP_URL }), false);
  for (const hote of ["localhost", "127.0.0.1", "[::1]"]) assert.equal(estHoteDeLApplication(hote, { ...PROD, NODE_ENV: "development" }), true, hote);
});

test("G2 : un x-forwarded-host écrit par le visiteur n'ouvre jamais l'application sur le domaine d'une entreprise", () => {
  for (const annonce of ["yzox-command.netlify.app", "foo.netlify.app", "127.0.0.1", "[::1]", "localhost", "app.exemple.ch", "app.exemple.ch, devis.b.ch"]) {
    const espace = espaceDesEntetes(new Headers({ host: "devis.b.ch", "x-forwarded-host": annonce }), PROD);
    assert.equal(espace.type, "client", annonce);
    // Mélange : aucun devis ne s'ouvre (hôte douteux).
    assert.deepEqual(espace, { type: "client", hote: null }, annonce);
  }
  // Et l'inverse : sur l'adresse de l'application, annoncer un domaine d'entreprise ne donne que la page neutre.
  assert.deepEqual(espaceDesEntetes(new Headers({ host: "app.exemple.ch", "x-forwarded-host": "devis.b.ch" }), PROD), { type: "client", hote: null });
});

test("espace : toutes les valeurs à l'application → application ; un seul domaine → ce client ; doute → client sans hôte", () => {
  assert.deepEqual(espaceDesEntetes(new Headers({ host: "app.exemple.ch" }), PROD), { type: "application" });
  assert.deepEqual(espaceDesEntetes(new Headers({ host: "app.exemple.ch", "x-forwarded-host": "yzox-command.netlify.app" }), PROD), { type: "application" });
  assert.deepEqual(espaceDesEntetes(new Headers({ host: "devis.b.ch", "x-forwarded-host": "devis.b.ch" }), PROD), { type: "client", hote: "devis.b.ch" });
  assert.deepEqual(espaceDesEntetes(new Headers({ host: "devis.a.ch", "x-forwarded-host": "devis.b.ch" }), PROD), { type: "client", hote: null });
  assert.deepEqual(espaceDesEntetes(new Headers({ host: "app.exemple.ch", "x-forwarded-host": "" }), PROD), { type: "client", hote: null });
  assert.deepEqual(espaceDesEntetes(new Headers(), PROD), { type: "client", hote: null });
  // En production, localhost n'est pas l'application.
  assert.deepEqual(espaceDesEntetes(new Headers({ host: "localhost:3000" }), PROD), { type: "client", hote: "localhost" });
  // Sans APP_URL (ou illisible), tout hôte est l'application, comme avant.
  for (const env of [{}, { APP_URL: "" }, { APP_URL: "http://[bad" }]) {
    assert.deepEqual(espaceDesEntetes(new Headers({ host: "devis.b.ch" }), env), { type: "application" });
  }
});
