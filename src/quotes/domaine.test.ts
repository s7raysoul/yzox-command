import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseDesLiens, adresseNeutreDesLiens, domaineBranche, etatDeLAdresse, nettoyerDomaine } from "./domaine";

test("domaine saisi : nettoyé (minuscules, sans https:// ni chemin ni point final, accents en xn--)", () => {
  const juste = (saisie: string, attendu: string) => assert.deepEqual(nettoyerDomaine(saisie), { domaine: attendu }, saisie);
  juste("devis.fs-carrelage.ch", "devis.fs-carrelage.ch");
  juste("  HTTPS://Devis.FS-Carrelage.ch/devis/accepter?x=1#y ", "devis.fs-carrelage.ch");
  juste("http://devis.exemple.ch/", "devis.exemple.ch");
  juste("devis.exemple.ch.", "devis.exemple.ch");
  juste("fs-carrelage.ch", "fs-carrelage.ch");
});

test("domaine saisi : refusé en clair (forme, port, IP, adresse locale, adresse de l'application)", () => {
  const refus = (saisie: string, mot: RegExp) => {
    const r = nettoyerDomaine(saisie);
    assert.ok("error" in r, saisie);
    assert.match(r.error, mot, saisie);
  };
  for (const faux of ["devis", "devis..exemple.ch", "-devis.exemple.ch", "devis_x.exemple.ch", "devis.exemple.c", "dévis exemple.ch", "devis.exemple.123", `${"a".repeat(64)}.ch`, `${"a.".repeat(127)}ch`]) {
    refus(faux, /bonne forme/);
  }
  refus("", /Indiquez/);
  refus("devis.exemple.ch:8443", /port/);
  refus("devis.exemple.ch:", /port/);
  refus("user@devis.exemple.ch", /seulement le nom/);
  refus("192.168.1.10", /adresse IP/);
  refus("[::1]", /adresse IP/);
  refus("localhost", /bonne forme/);
  for (const local of ["devis.localhost", "serveur.local", "nas.home.arpa", "app.internal", "site.test", "x.example"]) refus(local, /site public/);
  refus("erigo-app.netlify.app", /réservée à l'application/);
  const avant = process.env.APP_URL;
  process.env.APP_URL = "https://app.exemple.ch";
  try {
    refus("App.Exemple.ch", /réservée à l'application/);
  } finally {
    if (avant === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = avant;
  }
});

const ENV = { APP_URL: "https://app.exemple.ch" };

test("adresse des liens : domaine vérifié, sinon l'adresse de l'application", () => {
  const repli = "https://app.exemple.ch";
  assert.equal(adresseDesLiens(null, repli, ENV), repli);
  assert.equal(adresseDesLiens({ quote_domain: null, quote_domain_verified_at: null }, repli, ENV), repli);
  assert.equal(adresseDesLiens({ quote_domain: "devis.exemple.ch", quote_domain_verified_at: null }, repli, ENV), repli);
  assert.equal(adresseDesLiens({ quote_domain: "devis.exemple.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" }, repli, ENV), "https://devis.exemple.ch");
  // Une valeur stockée de mauvaise forme n'entre jamais dans un lien.
  assert.equal(adresseDesLiens({ quote_domain: "Devis.Exemple.ch/x", quote_domain_verified_at: "2026-11-16T10:00:00Z" }, repli, ENV), repli);
  assert.equal(domaineBranche({ quote_domain: "localhost", quote_domain_verified_at: "2026-11-16T10:00:00Z" }, ENV), null);
});

test("état de l'adresse : pas de domaine, en attente, branché, avec la phrase à afficher", () => {
  assert.deepEqual(etatDeLAdresse({ quote_domain: null, quote_domain_verified_at: null }, ENV), {
    etat: "sans-domaine",
    domaine: null,
    phrase: "Pas de domaine : vos liens partent avec l'adresse de l'application.",
  });
  assert.deepEqual(etatDeLAdresse({ quote_domain: "devis.exemple.ch", quote_domain_verified_at: null }, ENV), {
    etat: "en-attente",
    domaine: "devis.exemple.ch",
    phrase: "En attente : devis.exemple.ch n'est pas encore vérifié. Vos liens partent avec l'adresse de l'application.",
  });
  assert.deepEqual(etatDeLAdresse({ quote_domain: "devis.exemple.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" }, ENV), {
    etat: "branche",
    domaine: "devis.exemple.ch",
    phrase: "Branché : vos liens partent avec devis.exemple.ch.",
  });
});

test("M2 : noms réservés comme la base (localhost, netlify.app, erigo.ch et sous-domaines), en clair", () => {
  for (const reserve of ["erigo.ch", "devis.erigo.ch", "ERIGO.ch.", "https://devis.erigo.ch/x", "netlify.app", "site.netlify.app", "a.b.localhost"]) {
    const r = nettoyerDomaine(reserve);
    assert.ok("error" in r && /réservée à l'application|site public/.test(r.error), reserve);
  }
  // Ressemble sans l'être : accepté.
  assert.deepEqual(nettoyerDomaine("devis.erigo-carrelage.ch"), { domaine: "devis.erigo-carrelage.ch" });
});

test("M2 : un caractère qui se changerait en un autre est refusé, jamais transformé en silence ; les accents sont convertis et montrés", () => {
  for (const trompeur of ["ⓔrigo.ch", "ｄevis.exemple.ch", "devis.exemple.ｃｈ", "devis.e\u0301xemple\u00ad.ch", "ﬁ.exemple.ch"]) {
    const r = nettoyerDomaine(trompeur);
    assert.ok("error" in r, trompeur);
    assert.match(r.error, /caractère spécial/, trompeur);
  }
  assert.deepEqual(nettoyerDomaine("devis.menuiserie-zürich.ch"), { domaine: "devis.xn--menuiserie-zrich-uzb.ch", converti: "devis.menuiserie-zürich.ch" });
  // Accent écrit en deux caractères (e + accent) : la même chose, une fois recomposé.
  assert.deepEqual(nettoyerDomaine("devis.bu\u0308cher.ch"), { domaine: "devis.xn--bcher-kva.ch", converti: "devis.bücher.ch" });
  assert.deepEqual(nettoyerDomaine("devis.xn--bcher-kva.ch"), { domaine: "devis.xn--bcher-kva.ch" });
});

test("M4 : sans APP_URL, aucun lien ne part avec le domaine d'une entreprise, et l'état le dit", () => {
  const verifie = { quote_domain: "devis.exemple.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" };
  for (const env of [{}, { APP_URL: "" }, { APP_URL: "http://[bad" }]) {
    assert.equal(adresseDesLiens(verifie, "https://app.netlify.app", env), "https://app.netlify.app");
    assert.equal(domaineBranche(verifie, env), null);
    const etat = etatDeLAdresse(verifie, env);
    assert.equal(etat.etat, "en-attente");
    assert.match(etat.phrase, /APP_URL\) n'est pas réglée sur le serveur/);
  }
  assert.equal(adresseDesLiens(verifie, "https://app.netlify.app", ENV), "https://devis.exemple.ch");
});

test("liens sans domaine : LIENS_CLIENTS_URL n'est retenue qu'en https et sur une adresse de l'application", () => {
  // L'équipe ouvre l'application par son nom de domaine ; l'adresse du site chez l'hébergeur reste une adresse de l'application.
  const env = { APP_URL: "https://www.exemple-app.ch", APP_HOSTS: "exemple-app.ch,mon-site.netlify.app", NODE_ENV: "production" };
  assert.equal(adresseNeutreDesLiens("https://mon-site.netlify.app", env), "https://mon-site.netlify.app");
  // Écrite avec une barre, un chemin ou des majuscules : la même adresse, sans chemin.
  assert.equal(adresseNeutreDesLiens(" HTTPS://Mon-Site.netlify.app/devis/ ", env), "https://mon-site.netlify.app");
  // Le nom Netlify du site, reconnu par SITE_NAME sans être dans APP_HOSTS.
  assert.equal(adresseNeutreDesLiens("https://mon-site.netlify.app", { APP_URL: "https://www.exemple-app.ch", SITE_NAME: "mon-site" }), "https://mon-site.netlify.app");
  // Vide, sans https, illisible : rien.
  for (const vide of [undefined, null, "", "   ", "mon-site.netlify.app", "http://mon-site.netlify.app", "https://", "https://[bad"]) {
    assert.equal(adresseNeutreDesLiens(vide, env), null, String(vide));
  }
  // Une adresse qui n'est pas à l'application : la page du devis ne s'y ouvrirait pas, le lien serait mort chez le client.
  for (const ailleurs of ["https://autre-site.netlify.app", "https://devis.entreprise-a.ch", "https://mon-site.netlify.app.evil.ch", "https://localhost"]) {
    assert.equal(adresseNeutreDesLiens(ailleurs, env), null, ailleurs);
  }
  // Sans APP_URL ni autre adresse connue, aucune adresse n'est reconnue.
  assert.equal(adresseNeutreDesLiens("https://mon-site.netlify.app", {}), null);
});
