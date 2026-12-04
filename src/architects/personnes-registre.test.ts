import assert from "node:assert/strict";
import { test } from "node:test";
import { personneSure } from "./dossier";
import { texteFoscSansPrive } from "./fosc";
import { morceauxDeFonction, nomDePersonne, phraseSansLieux } from "./personnes-registre";

// Les personnes du registre sans rien de privé (troisième relecture). Noms et lieux inventés ou communs, formes réelles du registre.

const sans = (t: string, ...interdits: string[]) => {
  for (const x of interdits) assert.ok(!t.includes(x), `« ${x} » reste dans « ${t} »`);
};

test("Feuille officielle, forme française « Nom, Prénom, de X, à Y, fonction, signature, parts »", () => {
  const t = texteFoscSansPrive("Associés-gérants: Robert, Luc, de La Sagne, au Locle, associé gérant, avec signature individuelle, pour 100 parts de CHF 100.");
  assert.equal(t, "Associés-gérants: Robert, Luc, associé gérant, avec signature individuelle, pour 100 parts de CHF 100.");
  for (const lieu of ["aux Diablerets", "au Mont-sur-Lausanne"]) {
    const u = texteFoscSansPrive(`Inscription: Robert, Luc, de Bulle, ${lieu}, associé, avec signature collective à deux.`);
    sans(u, "Diablerets", "Mont-sur-Lausanne", "Bulle");
    assert.match(u, /Robert, Luc, associé, avec signature collective à deux/);
  }
});

test("Feuille officielle, forme allemande, plusieurs communes d'origine, « St. Gallen » et « mit 2000 Stammanteilen »", () => {
  const t = texteFoscSansPrive("Eingetragene Personen neu: Muster, Hans, von Zürich, Basel und Luzern, in Bern, Gesellschafter und Geschäftsführer, mit Einzelunterschrift, mit 2000 Stammanteilen zu je CHF 10.");
  assert.equal(t, "Eingetragene Personen neu: Muster, Hans, Gesellschafter und Geschäftsführer, mit Einzelunterschrift, mit 2000 Stammanteilen zu je CHF 10.");
  const g = texteFoscSansPrive("Eingetragene Personen neu: Beispiel, Anna, von St. Gallen, in Wil SG, Präsidentin des Verwaltungsrates, mit Kollektivunterschrift zu zweien.");
  assert.equal(g, "Eingetragene Personen neu: Beispiel, Anna, Präsidentin des Verwaltungsrates, mit Kollektivunterschrift zu zweien.");
});

test("Feuille officielle, forme italienne « da X, in Y »", () => {
  const t = texteFoscSansPrive("Persone iscritte: Rossi, Marco, da Lugano, in Bellinzona, socio e gerente, con firma individuale, con 200 quote da CHF 100.");
  sans(t, "Lugano", "Bellinzona");
  assert.match(t, /Rossi, Marco, socio e gerente, con firma individuale, con 200 quote da CHF 100/);
});

test("Feuille officielle : nationalité seule, communes d'origine sans préposition, deux personnes", () => {
  const t = texteFoscSansPrive("Associés: Martin Paul, français, à Genève, associé, pour 10 parts, et Dupont Jean, Bâle et Berne, à Nyon, associé, pour 10 parts, tous deux avec signature individuelle.");
  sans(t, "français", "Genève", "Bâle", "Berne", "Nyon");
  assert.match(t, /Martin Paul, associé, pour 10 parts, et Dupont Jean, associé, pour 10 parts, tous deux avec signature individuelle/);
});

test("personneSure (rapport de l'IA) : nom « Nom, Prénom » au plus ; fonction, parts, signature sans lieu", () => {
  const s = (u: unknown) => (typeof u === "string" ? u : null);
  const p = (q: Record<string, unknown>) => personneSure({ ...q, source: "https://amtsblattportal.ch/api/v1/publications/x/xml" }, s, "source");
  const cas: [Record<string, unknown>, string][] = [
    [{ nom: "Robert, Luc, de La Sagne, au Locle", fonction: "associé" }, "Robert, Luc"],
    [{ nom: "Robert, Luc, aux Diablerets", fonction: "associé" }, "Robert, Luc"],
    [{ nom: "Rossi, Marco, da Lugano, in Bellinzona", fonction: "socio" }, "Rossi, Marco"],
    [{ nom: "Martin Paul, français", fonction: "associé" }, "Martin Paul"],
    [{ nom: "Dupont Jean, Bâle et Berne", fonction: "associé" }, "Dupont Jean"],
    [{ nom: "Muster, Hans, von Zürich, Basel und Luzern, in Bern", fonction: "Gesellschafter" }, "Muster, Hans"],
    [{ nom: "Pierre de Meuron", fonction: "associé" }, "Pierre de Meuron"],
  ];
  for (const [q, nom] of cas) assert.equal(p(q)?.nom, nom, JSON.stringify(q));
  const r = p({ nom: "Robert, Luc", fonction: "associé gérant, au Locle, français", parts: "mit 2000 Stammanteilen, Bern", signature: "signature individuelle, de La Sagne" });
  assert.deepEqual([r?.fonction, r?.parts, r?.signature], ["associé gérant", "mit 2000 Stammanteilen", "signature individuelle"]);
});

test("les morceaux seuls", () => {
  assert.equal(nomDePersonne("de Bulle"), "");
  assert.equal(nomDePersonne("Robert, Luc, Bulle"), "Robert, Luc");
  assert.equal(morceauxDeFonction("président, Fribourg"), "président");
  assert.equal(phraseSansLieux("Nouvelle société anonyme"), "Nouvelle société anonyme");
});
