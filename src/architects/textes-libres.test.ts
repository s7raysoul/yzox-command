import assert from "node:assert/strict";
import { test } from "node:test";
import { PHRASES_ASSOCIES, dossierLu, personneSure, validerDossier } from "./dossier";
import { texteFoscSansPrive } from "./fosc";
import { morceauxDeFonction, nomsDansLeTexte } from "./personnes-registre";
import { marqueDePersonne } from "./texte-prive";

// Cinquième relecture : un texte libre du dossier ne parle pas d'une personne. Noms et lieux inventés ou communs.

const SOURCE = "https://www.zorglub-architectes.ch/bureau";

/** Un rapport de l'IA qui met la phrase donnée dans chaque texte libre (taille, spécialité, titre, « Pas trouvé », note). */
function rapportAvec(t: string, personnes: unknown[] = []) {
  return {
    coordonnees: { email: null, telephone: null, website: null, coordonnees_privees: false },
    registre: { forme: null, capital: null, date_inscription: null, siege: null, source_url: null, personnes },
    bureau: { taille: t, specialites: [t], source_url: SOURCE, realisations: [{ titre: t, lieu: null, annee: null, source_url: SOURCE }] },
    non_trouve: [`Réalisations : ${t}`, `Associés et parts : ${t}`],
    note: t,
  };
}

/** Tout ce qui est gardé d'un rapport (validé, puis relu de la base comme la carte le fait). */
function garde(t: string, options: { personnes?: unknown[]; nomsConnus?: string[] } = {}) {
  const v = validerDossier(rapportAvec(t, options.personnes), { bureau: true, nomDuBureau: "Zorglub Architectes Sàrl", nomsConnus: options.nomsConnus });
  assert.ok(!("erreur" in v));
  const relu = dossierLu({ ...v.dossier, registre: { ...v.dossier.registre, officiel: null } });
  return { v, relu, json: JSON.stringify([v.dossier, v.coordonnees.note, relu]) };
}

const PRIVEES = [
  "Registre : Exemplo Jean, de et à Bulle, associé gérant",
  "Eingetragen: Probe Hans, von und in Sankt Gallen, Gesellschafter",
  "Persone: Rossi Marco, da e a Lugano, socio",
  "Associés : Exemplo Jean, de Bulle, à Pully, et Essai Anne, d'Estavayer-le-Lac, à Romont",
  "Exemplo Jean, de Bulle, domicilié au Mont-sur-Lausanne",
  "Exemplo Jean, Français, associé",
  "Exemplo Jean, française",
  "Exemplo Anna, Italienne",
  "Exemplo Jean, de nationalité française",
  "Probe Hans, geb. 1975",
  "Probe Hans, Mitglied, Jahrgang 1975",
  "Exemplo Jean (1975), associé gérant",
  "Exemplo Jean, âgé de 51 ans",
  "Exemplo Jean, mit Wohnsitz in Bern",
  "Exemplo Jean, originaire de Bulle",
];

test("B1 : une ligne qui porte une marque de personne est écartée EN ENTIER, avant toute coupe, et comptée", () => {
  for (const t of PRIVEES) {
    const { v, relu, json } = garde(t);
    assert.equal(v.dossier.bureau.taille, null, t);
    assert.deepEqual(v.dossier.bureau.specialites, [], t);
    assert.deepEqual(v.dossier.bureau.realisations, [], t);
    assert.equal(v.dossier.note, null, t);
    assert.equal(v.coordonnees.note, "", t);
    assert.ok(!v.dossier.nonTrouve.some((l) => l.startsWith("Réalisations")), t);
    assert.ok((v.dossier.lignesEcartees ?? 0) >= 4, `${t} : ${v.dossier.lignesEcartees}`);
    for (const mot of ["Exemplo", "Probe", "Rossi", "Bulle", "Pully", "Lugano", "Gallen", "1975", "51 ans", "Français", "française", "Italienne", "Bern"]) {
      if (t.includes(mot)) assert.ok(!json.includes(mot), `« ${mot} » gardé de « ${t} »`);
    }
    assert.equal(relu?.bureau.taille, null);
  }
  // Coupée à 80 caractères, la ligne aurait gardé « … et Essai Anne, d'Estavayer-le-Lac, à » : elle est jugée entière.
  assert.ok(!garde(PRIVEES[3]).json.includes("Estavayer"));
});

test("B1 : un sujet « Associés et parts » de l'IA n'est jamais gardé ; seule la phrase fixe du code passe", () => {
  const { v } = garde("pas trouvés, mais le site cite Exemplo Jean comme fondateur");
  assert.ok(!v.dossier.nonTrouve.some((l) => l.startsWith("Associés et parts")));
  const relu = dossierLu({ version: 1, registre: {}, bureau: {}, nonTrouve: [PHRASES_ASSOCIES[0], "Associés et parts : Exemplo Jean, sans parts", "Gérants : Essai Anne"] });
  assert.deepEqual(relu?.nonTrouve, [PHRASES_ASSOCIES[0]]);
});

test("B1 : le nom d'une personne connue du dossier, suivi d'une virgule ou d'une parenthèse, écarte la ligne", () => {
  const personnes = [{ nom: "Quidamoz, Luc", fonction: "associé gérant", parts: null, signature: null, source_url: SOURCE }];
  assert.equal(garde("équipe de 4, dont Quidamoz, architecte", { personnes }).v.dossier.bureau.taille, null);
  assert.equal(garde("équipe autour de Quidamoz (fondateur)", { personnes }).v.dossier.bureau.taille, null);
  // Un nom lu dans la Feuille officielle compte aussi.
  const noms = nomsDansLeTexte("Associés-gérants: Bidulex, Anne, associée gérante, et Truchot Paul, associé.");
  assert.deepEqual(noms, ["Bidulex", "Truchot Paul"]);
  assert.equal(garde("Bidulex, pour la partie technique", { nomsConnus: noms }).v.dossier.bureau.taille, null);
  // Un mot du nom du bureau n'est jamais un nom à surveiller (« Zorglub, Fribourg » reste).
  assert.equal(garde("Zorglub, 8 collaborateurs", { personnes: [{ ...personnes[0], nom: "Zorglub, Luc" }] }).v.dossier.bureau.taille, "Zorglub, 8 collaborateurs");
});

test("B1 : ce qui ne parle pas d'une personne reste intact", () => {
  for (const t of [
    "trouvé sur le site de Zorglub à Fribourg",
    "Rénovation de la cure de Bulle à Fribourg",
    "bureau d'architecture à Bulle",
    "projets à Lausanne et à Vevey",
    "Villa De Testaz à Pully",
    "8 collaborateurs, dont 3 architectes",
  ]) {
    const { v } = garde(t);
    assert.equal(v.dossier.bureau.taille, t.slice(0, 80), t);
    assert.equal(v.dossier.note, t, t);
    assert.equal(v.dossier.lignesEcartees, 0, t);
  }
  // Un titre de réalisation peut finir par son année.
  assert.equal(garde("Villa Exemplo (2019)").v.dossier.bureau.realisations[0]?.titre, "Villa Exemplo (2019)");
});

test("B1 point 3 : fonction, parts, signature ; un chiffre seulement avec un mot de parts ou de capital", () => {
  assert.equal(morceauxDeFonction("Mitglied, Jahrgang 1975"), "Mitglied");
  assert.equal(morceauxDeFonction("associé gérant (1975)"), "associé gérant");
  assert.equal(morceauxDeFonction("associé, âgé de 51 ans"), "associé");
  assert.equal(morceauxDeFonction("pour 100 parts de CHF 100"), "pour 100 parts de CHF 100");
  assert.equal(morceauxDeFonction("mit 2000 Stammanteilen"), "mit 2000 Stammanteilen");
  assert.equal(morceauxDeFonction("associé, 1975"), "associé");
  const s = (u: unknown) => (typeof u === "string" ? u : null);
  assert.deepEqual(personneSure({ nom: "Probe, Hans", fonction: "Mitglied, Jahrgang 1975", parts: "1975", signature: "Einzelunterschrift", source: SOURCE }, s, "source"), {
    nom: "Probe, Hans",
    fonction: "Mitglied",
    parts: null,
    signature: "Einzelunterschrift",
    source: SOURCE,
  });
});

test("B1 point 4 : Feuille officielle, la parenthèse de lieu est retirée avant la coupe aux virgules", () => {
  assert.equal(texteFoscSansPrive("Associés: Exemplo Jean (de Bulle, à Pully), associé gérant."), "Associés: Exemplo Jean, associé gérant.");
  assert.equal(texteFoscSansPrive("Associés: Exemplo Jean (Pully), associé gérant."), "Associés: Exemplo Jean, associé gérant.");
  assert.equal(texteFoscSansPrive("Mitglieder: Probe Hans (1975), Mitglied, mit Einzelunterschrift."), "Mitglieder: Probe Hans, Mitglied, mit Einzelunterschrift.");
});

test("B1 point 6, par propriété : vingt phrases de registre croisées, aucun lieu, nationalité ou année de l'entrée n'est gardé", () => {
  const noms = ["Exemplo Jean", "Probe, Hans", "Rossi Marco", "Quidamoz, Luc", "Essai Anne"];
  const formes: ((n: string) => { t: string; prive: string[] })[] = [
    (n) => ({ t: `${n}, de Bulle, à Pully, associé gérant`, prive: ["Bulle", "Pully"] }),
    (n) => ({ t: `${n}, von Zürich, in Bern, Gesellschafter`, prive: ["Zürich", "Bern"] }),
    (n) => ({ t: `${n}, da Lugano, in Bellinzona, socio`, prive: ["Lugano", "Bellinzona"] }),
    (n) => ({ t: `${n}, français, à Genève, associé`, prive: ["français", "Genève"] }),
    (n) => ({ t: `${n}, geb. 1975, mit Wohnsitz in Thun`, prive: ["1975", "Thun"] }),
    (n) => ({ t: `${n} (1980), de et à Romont, gérant`, prive: ["1980", "Romont"] }),
    (n) => ({ t: `${n}, italiana, nata a Locarno, socia`, prive: ["italiana", "Locarno"] }),
    (n) => ({ t: `${n}, deutscher Staatsangehöriger, in Basel`, prive: ["deutscher", "Basel"] }),
  ];
  let n = 0;
  for (let i = 0; i < 20; i++) {
    const { t, prive } = formes[i % formes.length](noms[i % noms.length]);
    const { json } = garde(t);
    for (const p of prive) assert.ok(!json.includes(p), `« ${p} » gardé de « ${t} »`);
    assert.ok(marqueDePersonne(t), t);
    n++;
  }
  assert.equal(n, 20);
});
