import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseDesLiens, domaineBranche, etatDeLAdresse, nettoyerDomaine } from "./domaine";

test("domaine saisi : nettoyé (minuscules, sans https:// ni chemin ni point final, accents en xn--)", () => {
  const juste = (saisie: string, attendu: string) => assert.deepEqual(nettoyerDomaine(saisie), { domaine: attendu }, saisie);
  juste("devis.fs-carrelage.ch", "devis.fs-carrelage.ch");
  juste("  HTTPS://Devis.FS-Carrelage.ch/devis/accepter?x=1#y ", "devis.fs-carrelage.ch");
  juste("http://devis.exemple.ch/", "devis.exemple.ch");
  juste("devis.exemple.ch.", "devis.exemple.ch");
  juste("devis.menuiserie-zürich.ch", "devis.xn--menuiserie-zrich-uzb.ch");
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
  refus("erigo-app.netlify.app", /adresse de l'application/);
  const avant = process.env.APP_URL;
  process.env.APP_URL = "https://app.exemple.ch";
  try {
    refus("App.Exemple.ch", /adresse de l'application/);
  } finally {
    if (avant === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = avant;
  }
});

test("adresse des liens : domaine vérifié, sinon l'adresse de l'application", () => {
  const repli = "https://app.exemple.ch";
  assert.equal(adresseDesLiens(null, repli), repli);
  assert.equal(adresseDesLiens({ quote_domain: null, quote_domain_verified_at: null }, repli), repli);
  assert.equal(adresseDesLiens({ quote_domain: "devis.exemple.ch", quote_domain_verified_at: null }, repli), repli);
  assert.equal(adresseDesLiens({ quote_domain: "devis.exemple.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" }, repli), "https://devis.exemple.ch");
  // Une valeur stockée de mauvaise forme n'entre jamais dans un lien.
  assert.equal(adresseDesLiens({ quote_domain: "Devis.Exemple.ch/x", quote_domain_verified_at: "2026-11-16T10:00:00Z" }, repli), repli);
  assert.equal(domaineBranche({ quote_domain: "localhost", quote_domain_verified_at: "2026-11-16T10:00:00Z" }), null);
});

test("état de l'adresse : pas de domaine, en attente, branché, avec la phrase à afficher", () => {
  assert.deepEqual(etatDeLAdresse({ quote_domain: null, quote_domain_verified_at: null }), {
    etat: "sans-domaine",
    domaine: null,
    phrase: "Pas de domaine : vos liens partent avec l'adresse de l'application.",
  });
  assert.deepEqual(etatDeLAdresse({ quote_domain: "devis.exemple.ch", quote_domain_verified_at: null }), {
    etat: "en-attente",
    domaine: "devis.exemple.ch",
    phrase: "En attente : devis.exemple.ch n'est pas encore vérifié. Vos liens partent avec l'adresse de l'application.",
  });
  assert.deepEqual(etatDeLAdresse({ quote_domain: "devis.exemple.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" }), {
    etat: "branche",
    domaine: "devis.exemple.ch",
    phrase: "Branché : vos liens partent avec devis.exemple.ch.",
  });
});
