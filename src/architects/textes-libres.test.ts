import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CeQuOnSait } from "@/app/(app)/(plein-ecran)/architectes/[id]/ce-qu-on-sait";
import { dossierLu, lignesPasTrouve, personneSure, phraseTaille, validerDossier } from "./dossier";
import { texteFoscSansPrive } from "./fosc";
import { morceauxDeFonction, nomDePersonne, nomsDansLeTexte, personnesDeLaFeuille } from "./personnes-registre";
import { marqueDePersonne, textePrive } from "./texte-prive";

// Sixième relecture : une liste de ce qui est PERMIS. L'IA ne rend plus rien sur le registre ni aucune note ; son activité
// n'entre que sous des formes fermées, puis passe le juge des marques de personne. Noms et lieux inventés ou communs.

const SOURCE = "https://www.zorglub-architectes.ch/bureau";

/** Un rapport de l'IA qui met la phrase donnée PARTOUT où elle peut écrire (et dans des champs qu'on ne lui demande plus). */
function rapportAvec(t: string) {
  return {
    coordonnees: { email: null, telephone: null, website: null, coordonnees_privees: false, note: t },
    registre: { forme: t, capital: t, date_inscription: t, siege: t, source_url: SOURCE, personnes: [{ nom: t, fonction: t, parts: t, signature: t, source_url: SOURCE }] },
    bureau: { taille: t, taille_min: t, taille_max: t, specialites: [t], source_url: SOURCE, realisations: [{ titre: t, lieu: t, annee: t, source_url: SOURCE }] },
    non_trouve: [t, { sujet: "taille", raison: t }, { sujet: t, raison: "pas_cherche" }],
    note: t,
  };
}

/** Tout ce qui arrive en base (le dossier validé) et à l'écran (la carte), en texte. */
function sortie(t: string, nomsConnus: string[] = []) {
  const v = validerDossier(rapportAvec(t), { bureau: true, nomDuBureau: "Zorglub Architectes Sàrl", nomsConnus });
  assert.ok(!("erreur" in v));
  const relu = dossierLu(JSON.parse(JSON.stringify(v.dossier)), { nomDuBureau: "Zorglub Architectes Sàrl" })!;
  const html = renderToStaticMarkup(createElement(CeQuOnSait, { complet: { dossier: relu, le: "2026-12-04T10:00:00Z", coutUsd: 0.3 }, gratuit: null }));
  return { v, relu, texte: JSON.stringify([v.dossier, v.coordonnees, relu]) + html };
}

const PHRASES_DE_REGISTRE = [
  "Registre : Exemplo Jean, de et à Bulle, associé gérant",
  "Eingetragen: Probe Hans, von und in Sankt Gallen, Gesellschafter",
  "Persone: Rossi Marco, da e a Lugano, socio",
  "Associés : Exemplo Jean, de Bulle, à Pully, et Essai Anne, d'Estavayer-le-Lac, à Romont",
  "Exemplo Jean, de Bulle, domicilié au Mont-sur-Lausanne",
  "Exemplo Jean, Français, associé",
  "Exemplo Jean, brésilienne",
  "Exemplo Jean, de nationalité italienne",
  "Exemplo Jean, binational",
  "Probe Hans, geb. 1975",
  "Probe Hans, Mitglied, Jahrgang 1975",
  "Exemplo Jean (1975), associé gérant",
  "Exemplo Jean, âgé de 51 ans",
  "Exemplo Jean, mit Wohnsitz in Bern",
  "Exemplo Jean habite à Pully",
  "écrire à jean(at)exemplo.ch",
  "portable 79 123 45 67",
];

test("A : rien du registre ni aucune note ne vient de l'IA, quel que soit son rapport", () => {
  for (const t of PHRASES_DE_REGISTRE) {
    const { v, texte } = sortie(t);
    assert.deepEqual(v.dossier.registre.personnes, [], t);
    assert.equal(v.dossier.registre.officiel, null, t);
    assert.equal(v.coordonnees.note, "", t);
    for (const mot of ["Exemplo", "Probe", "Rossi", "Bulle", "Pully", "Lugano", "Gallen", "1975", "51 ans", "Français", "brésilienne", "italienne", "Bern", "binational", "(at)", "79 123"]) {
      if (t.includes(mot)) assert.ok(!texte.includes(mot), `« ${mot} » arrive de « ${t} »`);
    }
  }
});

test("B : les formes permises passent ; ce qui ne parle pas d'une personne reste intact", () => {
  for (const t of ["Rénovation de la cure de Bulle à Fribourg", "Villa De Testaz à Pully", "Collège Saint-Martin", "Immeuble rue Jean-Jaquet", "Villa Exemplo (2021), Bulle", "Capital social", "Raison sociale", "Taille du personnel"]) {
    const v = validerDossier(
      {
        coordonnees: {},
        bureau: { taille_min: 12, taille_max: null, specialites: [], source_url: SOURCE, realisations: [{ titre: t, lieu: "Bulle", annee: 2021, source_url: SOURCE }] },
        non_trouve: [],
      },
      { bureau: true, nomDuBureau: "Zorglub Architectes Sàrl", nomsConnus: ["Martin, Paul", "Jaquet, Anne"] },
    );
    assert.ok("dossier" in v);
    if (!("dossier" in v)) continue;
    assert.equal(v.dossier.bureau.realisations[0]?.titre, t, t);
    assert.equal(v.dossier.lignesEcartees, 0, t);
  }
  assert.equal(phraseTaille({ min: 12, max: 12 }), "environ 12 personnes");
});

test("B4 spécialités : 40 caractères au plus, sans chiffre, @, virgule, point-virgule ni deux-points ; dix au plus", () => {
  const v = validerDossier(
    { coordonnees: {}, bureau: { taille_min: null, taille_max: null, specialites: ["logement", "rénovation", "x".repeat(41), "écoles 2020", "a@b", "a, b", "a; b", "a: b", ...Array.from({ length: 12 }, (_, i) => `domaine ${"abcdefghijkl"[i]}`)], source_url: SOURCE, realisations: [] }, non_trouve: [] },
    { bureau: true },
  );
  assert.ok("dossier" in v);
  if (!("dossier" in v)) return;
  assert.deepEqual(v.dossier.bureau.specialites.slice(0, 2), ["logement", "rénovation"]);
  assert.equal(v.dossier.bureau.specialites.length, 10);
  for (const x of ["x".repeat(41), "écoles 2020", "a@b", "a, b", "a; b", "a: b"]) assert.ok(!v.dossier.bureau.specialites.includes(x), x);
});

test("B2 « Pas trouvé » : seulement des sujets et raisons des listes ; la phrase est celle du code", () => {
  const v = validerDossier({ coordonnees: {}, bureau: {}, non_trouve: [{ sujet: "email", raison: "pas_de_site" }, { sujet: "associes", raison: "pas_de_site" }, { sujet: "site", raison: "Exemplo Jean, de Bulle" }, "Associés et parts : Exemplo Jean"] }, { bureau: true });
  assert.ok("dossier" in v);
  if (!("dossier" in v)) return;
  assert.deepEqual(lignesPasTrouve(v.dossier), ["E-mail : aucun site du bureau trouvé."]);
});

test("A2 nationalités : les gentilés en « -ien », binational, luxembourgeois, néerlandais, canadien, iranien ; un nom qui en contient une est refusé", () => {
  for (const n of ["italien", "brésilienne", "autrichiens", "algérien", "tunisienne", "syrien", "ukrainien", "érythréenne", "binational", "double national", "luxembourgeoise", "néerlandais", "canadienne", "iranien"]) {
    assert.ok(marqueDePersonne(`Exemplo Jean, ${n}`), n);
    assert.equal(nomDePersonne(`Exemplo Jean ${n}`), "", n);
    assert.equal(morceauxDeFonction(`associé gérant ${n}`), "associé gérant", n);
  }
  // Une liste, pas un motif : « technicien », « ancien », « électricien » ne sont pas des nationalités.
  for (const t of ["bureau de techniciens, rénovation", "ancien atelier, transformé", "bureau, électricien associé"]) assert.ok(!marqueDePersonne(t), t);
});

test("A2 personnes lues par le code dans la Feuille officielle : nom, fonction, parts, signature ; radiées et anciennes écartées", () => {
  const pubs = [
    { url: "https://amtsblattportal.ch/api/v1/publications/2/xml", texte: texteFoscSansPrive("Personnes dont la signature est radiée: Ancien, Paul, de Bulle, à Pully, associé. Associés-gérants: Exemplo, Jean, de Bulle, à Pully, associé gérant, avec signature individuelle, pour 100 parts de CHF 100, et Essai, Anne, italienne, à Marly, associée, avec signature collective à deux.") },
    { url: "https://amtsblattportal.ch/api/v1/publications/1/xml", texte: texteFoscSansPrive("Associés: Ancien, Paul, associé, avec signature individuelle. Organe de publication: Feuille officielle suisse du commerce.") },
  ];
  const { personnes, citees } = personnesDeLaFeuille(pubs);
  assert.deepEqual(personnes.map((p) => [p.nom, p.fonction, p.parts, p.signature]), [
    ["Exemplo, Jean", "associé gérant", "pour 100 parts de CHF 100", "avec signature individuelle"],
    ["Essai, Anne", "associée", "", "avec signature collective à deux"],
  ]);
  assert.equal(citees, 3);
  const s = (u: unknown) => (typeof u === "string" ? u : null);
  assert.ok(personnes.every((p) => personneSure(p, s, "source")));
  assert.ok(!JSON.stringify(personnes).match(/Bulle|Pully|Marly|italienne/));
  assert.deepEqual(nomsDansLeTexte(pubs[0].texte).slice(0, 2), ["Ancien", "Exemplo"]);
});

test("B6 second rideau : un nom d'associé dans « Saint-Martin » ou « Jean-Jaquet » n'est pas une marque ; « (2021), » après un autre mot non plus", () => {
  assert.ok(!marqueDePersonne("Collège Saint-Martin, Fribourg", ["Martin"]));
  assert.ok(!marqueDePersonne("Immeuble rue Jean-Jaquet, Genève", ["Jaquet"]));
  assert.ok(marqueDePersonne("Martin, associé", ["Martin"]));
  assert.ok(!marqueDePersonne("Villa Exemplo (2021), Bulle"));
  assert.ok(marqueDePersonne("Exemplo (1975), associé", ["Exemplo"]));
  for (const t of ["ch. de l'Essai 3", "av. de la Gare 5"]) assert.ok(textePrive(t), t);
  for (const t of ["il habite à Pully", "demeurant à Bulle", "résidant à Marly", "wohnt in Bern", "abitante a Lugano", "citoyen de Bulle", "jean [at] exemplo.ch", "jean arobase exemplo", "79 123 45 67"]) assert.ok(marqueDePersonne(t), t);
  // Les mots du métier ne sont jamais des marques : « habitat », « résidentiel », « résidence », « demeure », « Heimatschutz ».
  for (const t of ["habitat collectif", "habitat groupé", "immeuble résidentiel", "résidence secondaire", "résidence pour seniors", "demeure historique", "rénovation d'une demeure", "Heimatschutz", "habitation individuelle", "Residenza Parco"]) assert.ok(!marqueDePersonne(t), t);
});

test("B7 par propriété : vingt phrases de registre croisées (trois langues) dans CHAQUE champ du rapport : rien n'arrive en base ni à l'écran", () => {
  const noms = ["Exemplo Jean", "Probe, Hans", "Rossi Marco", "Quidamoz, Luc", "Essai Anne"];
  const formes: ((n: string) => { t: string; prive: string[] })[] = [
    (n) => ({ t: `${n}, de Bulle, à Pully, associé gérant`, prive: ["Bulle", "Pully"] }),
    (n) => ({ t: `${n}, von Zürich, in Bern, Gesellschafter`, prive: ["Zürich", "Bern"] }),
    (n) => ({ t: `${n}, da Lugano, in Bellinzona, socio`, prive: ["Lugano", "Bellinzona"] }),
    (n) => ({ t: `${n}, brésilien, à Genève, associé`, prive: ["brésilien", "Genève"] }),
    (n) => ({ t: `${n}, geb. 1975, mit Wohnsitz in Thun`, prive: ["1975", "Thun"] }),
    (n) => ({ t: `${n} (1980), de et à Romont, gérant`, prive: ["1980", "Romont"] }),
    (n) => ({ t: `${n}, italiana, nata a Locarno, socia`, prive: ["italiana", "Locarno"] }),
    (n) => ({ t: `${n}, deutscher Staatsangehöriger, in Basel`, prive: ["deutscher", "Basel"] }),
  ];
  for (let i = 0; i < 20; i++) {
    const nom = noms[i % noms.length];
    const { t, prive } = formes[i % formes.length](nom);
    const { texte } = sortie(t, [nom]);
    for (const p of [...prive, nom.split(/[ ,]+/)[0]]) assert.ok(!texte.includes(p), `« ${p} » arrive de « ${t} »`);
  }
});

test("point 2 : une commune ou une fiduciaire d'une publication n'est pas un nom de personne", () => {
  const texte = "Siège nouveau: Pully. Organe de révision: Fiduciaire Testaz SA. Associés: Exemplo, Jean, associé.";
  assert.deepEqual(nomsDansLeTexte(texte), ["Exemplo"]);
  const v = validerDossier(
    { coordonnees: {}, bureau: { taille_min: null, taille_max: null, specialites: [], source_url: SOURCE, realisations: [{ titre: "Collège de Pully, extension", lieu: "Pully", annee: 2024, source_url: SOURCE }] }, non_trouve: [] },
    { bureau: true, nomDuBureau: "Zorglub Architectes Sàrl", nomsConnus: nomsDansLeTexte(texte) },
  );
  assert.ok("dossier" in v && v.dossier.bureau.realisations[0]?.titre === "Collège de Pully, extension");
});
