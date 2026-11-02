import assert from "node:assert/strict";
import { test } from "node:test";
import { displayHeading, isShouting, sentenceCase } from "./sentence-case";

test("titres criés remis en casse de phrase, communes gardées", () => {
  assert.equal(
    sentenceCase("PROJET DE CONSTRUCTION PROVISOIRE SCOLAIRE A MOUDON", { keep: ["Moudon"] }),
    "Projet de construction provisoire scolaire a Moudon",
  );
  assert.equal(sentenceCase("NOUVELLE ÉCOLE DE MARLY CITÉ", { keep: ["Marly"] }), "Nouvelle école de Marly cité");
  // Commune retrouvée sans accents ni casse, réécrite comme dans keep.
  assert.equal(sentenceCase("RENOVATION DU COLLEGE DE GENEVE", { keep: ["Genève"] }), "Renovation du college de Genève");
  assert.equal(sentenceCase("TRANSFORMATION À LA CHAUX-DE-FONDS", { keep: ["La Chaux-de-Fonds"] }), "Transformation à La Chaux-de-Fonds");
  // Un mot qui contient la commune n'est pas la commune.
  assert.equal(sentenceCase("PISCINE DE MARLYSSE ET MARLY", { keep: ["Marly"] }), "Piscine de marlysse et Marly");
});

test("sigles, unités et mots avec un chiffre gardés", () => {
  assert.equal(sentenceCase("CFC 242 CHAUFFAGE EMS LES TILLEULS"), "CFC 242 chauffage EMS les tilleuls");
  // Titre simap réel : « joule » perd sa capitale (les noms propres hors communes ne sont pas reconnus).
  assert.equal(
    sentenceCase("RETROFIT DES CELLULES 6.4 kV DE JOULE PAR DE NOUVELLES CELLULES 24 KV SANS SF6"),
    "Retrofit des cellules 6.4 kV de joule par de nouvelles cellules 24 kV sans SF6",
  );
  assert.equal(sentenceCase("REMPLACEMENT DU BÂTIMENT B12 DU CHUV ET DE L'EPFL"), "Remplacement du bâtiment B12 du CHUV et de l'EPFL");
  assert.equal(sentenceCase("PANNEAUX SOLAIRES 30 KWH ET 2 MW POUR LA PPE"), "Panneaux solaires 30 kWh et 2 MW pour la PPE");
});

test("titres qui ne crient pas : rendus tels quels", () => {
  assert.equal(sentenceCase("Rénovation de la toiture"), "Rénovation de la toiture");
  assert.equal(sentenceCase("Villa ABC à Crissier"), "Villa ABC à Crissier");
  // Moins de 8 lettres : jamais « crié ».
  assert.equal(isShouting("VILLA A"), false);
  assert.equal(sentenceCase("VILLA A"), "VILLA A");
});

test("limite de 60 % de capitales", () => {
  // 10 lettres, 6 capitales : 60 %, pas au-delà.
  assert.equal(isShouting("ABCDEFghij"), false);
  // 10 lettres, 7 capitales.
  assert.equal(isShouting("ABCDEFGhij"), true);
  assert.equal(isShouting("PROJET DE CONSTRUCTION"), true);
});

test("titre d'un projet : titre officiel, résumé de l'IA, texte de l'avis, repli ; une ligne, coupé à max", () => {
  const base = { description: null, nature: null, commune: "Moudon" };
  assert.equal(displayHeading({ ...base, title: "PROJET DE CONSTRUCTION PROVISOIRE SCOLAIRE A MOUDON" }), "Projet de construction provisoire scolaire a Moudon");
  assert.equal(displayHeading({ ...base, title: null, project_analyses: { summary: "Transformation d'une villa" } }), "Transformation d'une villa");
  assert.equal(displayHeading({ ...base, title: null, project_analyses: [{ summary: "Agrandissement\n  d'un garage" }] }), "Agrandissement d'un garage");
  assert.equal(displayHeading({ ...base, title: null, description: "Démolition" }), "Démolition");
  assert.equal(displayHeading({ ...base, title: null }), "Projet sans titre");
  assert.equal(displayHeading({ ...base, title: null }, { fallback: "Projet" }), "Projet");
  // Commune avec une espace devant, comme certaines communes enregistrées.
  assert.equal(displayHeading({ ...base, commune: " Genève", title: "NOUVEAU COLLEGE A GENEVE" }), "Nouveau college a Genève");

  const long = "Construction d'un immeuble de logements avec parking souterrain et aménagements extérieurs";
  const clipped = displayHeading({ ...base, title: long }, { max: 60 });
  assert.ok(clipped.length <= 60, clipped);
  assert.ok(clipped.endsWith("…"));
  assert.ok(long.startsWith(clipped.slice(0, -1)));
  assert.equal(displayHeading({ ...base, title: "Court" }, { max: 60 }), "Court");
});
