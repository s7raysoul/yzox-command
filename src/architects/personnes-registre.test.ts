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

// ——— Quatrième relecture : textes libres, noms sans virgule, particules, nationalités en minuscules ———

test("B1 textes libres : l'origine et le domicile sont retirés ; l'adresse du bureau reste", async () => {
  const { sansOrigineNiDomicile, textePrive } = await import("./texte-prive");
  const cas: [string, string][] = [
    ["Associés et parts : Exemplo Jean, de Bulle, à Pully, sans parts publiées", "Associés et parts : Exemplo Jean, sans parts publiées"],
    ["3 personnes dont Exemplo Jean, de Bulle, à Pully", "3 personnes dont Exemplo Jean"],
    ["Exemplo Jean, mit Wohnsitz in Bern, Gesellschafter", "Exemplo Jean, Gesellschafter"],
    ["Exemplo Anne, domiciliée à Pully, associée", "Exemplo Anne, associée"],
    ["Exemplo Anna, domiciliata a Lugano", "Exemplo Anna"],
    ["Hans Probe von Zürich, Basel, und Luzern, in Bern", "Hans Probe"],
    ["Jean Exemplo (de Lausanne, à Pully), associé", "Jean Exemplo, associé"],
    ["Bureau de Bulle, Rue de l'Essai 1, 1630 Bulle", "Bureau de Bulle, Rue de l'Essai 1, 1630 Bulle"],
    ["Atelier fondé à Fribourg en 2001", "Atelier fondé à Fribourg en 2001"],
  ];
  for (const [entree, sortie] of cas) assert.equal(sansOrigineNiDomicile(entree), sortie, entree);
  assert.ok(textePrive("Exemplo Jean, de Bulle, à Pully"));
  assert.ok(textePrive("mit Wohnsitz in Bern"));
  assert.ok(!textePrive("Bureau de Bulle"));
  // « de X à Y » sans virgule de registre n'est plus une marque (cinquième relecture).
  assert.ok(!textePrive("Rénovation de la cure de Bulle à Fribourg"));
});

test("B1 dossier relu : une taille, une ligne « Pas trouvé » ou une note qui parle d'une personne est écartée en entier", async () => {
  const { dossierLu } = await import("./dossier");
  const d = dossierLu({
    version: 1,
    registre: {},
    bureau: { taille: "3 personnes dont Exemplo Jean, de Bulle, à Pully", source: "https://www.exemple.invalid/" },
    nonTrouve: ["Associés et parts : Exemplo Jean, de Bulle, à Pully, sans parts publiées", "Site : pas de page projets"],
    note: "Exemplo Jean, von Zürich in Bern, est l'associé.",
  });
  assert.equal(d?.bureau.taille, null);
  assert.deepEqual(d?.nonTrouve, ["Site : pas de page projets"]);
  assert.equal(d?.note, null);
  for (const prive of ["Bulle", "Pully", "Zürich", "Bern", "Exemplo"]) assert.ok(!JSON.stringify(d).includes(prive), prive);
});

test("B1 noms sans virgule et fonctions : le lieu est retiré", () => {
  const noms: [string, string][] = [
    ["Jean Exemplo (de Lausanne, à Pully)", "Jean Exemplo"],
    ["Jean Exemplo de Lausanne à Pully", "Jean Exemplo"],
    ["Jean Exemplo (Pully)", "Jean Exemplo"],
    ["Hans Probe von Zürich in Bern", "Hans Probe"],
    ["Jean Exemplo à Pully", "Jean Exemplo"],
    ["Pierre de Meuron", "Pierre de Meuron"],
  ];
  for (const [entree, sortie] of noms) assert.equal(nomDePersonne(entree), sortie, entree);
  assert.equal(morceauxDeFonction("associé gérant au Locle"), "associé gérant");
  assert.equal(morceauxDeFonction("Gesellschafter in Bern"), "Gesellschafter");
  assert.equal(morceauxDeFonction("associé gérant, de Bulle, à Pully"), "associé gérant");
});

test("mineur 1 : une particule en tête du nom n'est pas une origine", () => {
  for (const [entree, sortie] of [
    ["Da Exemplo, João", "Da Exemplo, João"],
    ["Di Prova, Luca", "Di Prova, Luca"],
    ["De Testaz, Pierre", "De Testaz, Pierre"],
    ["Von Probe, Peter", "Von Probe, Peter"],
    ["de Testaz, Pierre", "de Testaz, Pierre"],
  ]) assert.equal(nomDePersonne(entree), sortie, entree);
  assert.equal(texteFoscSansPrive("Associés: De Testaz, Pierre, de Bulle, à Pully, associé."), "Associés: De Testaz, Pierre, associé.");
});

test("I5 nationalités en minuscules, quelles qu'elles soient ; « und Luzern » n'est pas un nouveau nom", () => {
  assert.equal(
    texteFoscSansPrive("Associés: Exemplo, João, brésilien, à Renens VD, associé, avec signature individuelle."),
    "Associés: Exemplo, João, associé, avec signature individuelle.",
  );
  assert.equal(
    texteFoscSansPrive("Associée: Exemplo, Ewa, polonaise, à Lausanne, associée gérante, avec signature individuelle."),
    "Associée: Exemplo, Ewa, associée gérante, avec signature individuelle.",
  );
  assert.equal(
    texteFoscSansPrive("Eingetragene Personen: Probe, Hans, von Zürich, Basel, und Luzern, in Bern, Gesellschafter, mit Einzelunterschrift."),
    "Eingetragene Personen: Probe, Hans, Gesellschafter, mit Einzelunterschrift.",
  );
  // Un vrai nouveau nom après des lieux reste.
  assert.match(texteFoscSansPrive("Associés: Probe, Hans, von Bern, in Thun, associé, und Muster Anna, von Uri, in Zug, associée."), /und Muster Anna, associée/);
  assert.equal(nomDePersonne("Exemplo, João, brésilien"), "Exemplo, João");
});
