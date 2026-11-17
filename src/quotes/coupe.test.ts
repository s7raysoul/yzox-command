import assert from "node:assert/strict";
import { test } from "node:test";
import { coupeGeometry, coupeLayers, hasCoupe, type CoupeLayer } from "./coupe";

type P = { cfc: string | null; designation: string; total: number | null; unit_price: number | null; option?: boolean };
const p = (cfc: string | null, designation: string, total: number | null, option = false): P => ({
  cfc,
  designation,
  total,
  unit_price: total === null ? null : 1,
  option,
});

// Postes enregistrés de la base locale (MS Charpente et Couverture), totaux enregistrés (displayPositions de la version acceptée).
const MS_2026_002 = [
  p("224.0", "Couverture en tuiles plates à emboîtement terre cuite (type Jura), pose alignée, fourniture et pose", 11328),
  p("224.0", "Lattage et contre-lattage épicéa/sapin pour tuiles à emboîtement (contre-lattes 45x50, lattes 24x48), y c. étanchement des clous", 5439.8),
  p("224.0", "Faîtage en tuiles faîtières demi-rondes terre cuite, fixées par crochets", 929.11),
  p("224.0", "Façon de rives avec tuiles virevents terre cuite, plus-value sur couverture", 1283.34),
];
const MS_2026_003 = [
  p("224.0", "Couverture en tuiles plates à emboîtement terre cuite type Jura, pose alignée, fourniture et pose", 11325.6),
  p("224.0", "Lattage épicéa/sapin 24x48 mm pour tuiles à emboîtement, entraxe 341-370 mm, cloué", 2371.3),
  p("224.0", "Faîtage en tuiles faîtières demi-rondes terre cuite, fixées avec crochets", 929.11),
  p("224.0", "Façon de rives avec tuiles virevents terre cuite, plus-value sur couverture", 1284.83),
];
const MS_2026_001 = [
  p("214.1", "Démontage de la charpente existante (pannes et chevrons), descente et stockage sur chantier", 13525.2),
  p("214.1", "Repose de la charpente existante sur les murs surélevés (pannes et chevrons), y compris adaptations et fixations", 10530),
  p("214.1", "Lucarnes à deux pans sur mesure (3 au sud, larg. 2.00 m ; 2 au nord, larg. 3.00 m), réalisation complète", 140061.25),
  p("224.2", "Fenêtre de toit 78x118 cm avec cadre de raccordement", 1726.5),
  p("214.6", "Pare-vapeur / frein-vapeur sous chevrons", 3204),
  p("214.6", "Isolation thermique entre chevrons existants", 6057),
  p("214.6", "Isolation sur chevrons en panneaux de fibres de bois rainés-crêtés", 8514),
  p("214.6", "Pare-pluie / lé de sous-couverture", 2819.7),
  p("224.0", "Contre-lattage 45x50 et lattage 24x48 pour tuiles à emboîtement", 5393.7),
  p("224.0", "Couverture en tuiles à emboîtement en terre cuite (type Jura)", 11232),
  p("224.0", "Faîtage en tuiles faîtières", 929.11),
  p("224.0", "Rives avec tuiles virevents", 1273.44),
  p("224", "Chéneau demi-rond inox développement 330 mm", 1203.02),
  p("224", "Bavette d'égout inox développement 250 mm", 1142.96),
  p("224", "Crochets de chéneau inox", 800.1),
  p("224", "Tuyaux de descente EP inox DN 100", 490),
  p("224", "Colliers de descente inox DN 100", 293.6),
  p("214.1", "Couvert à voiture en bois (structure porteuse : poteaux, sommiers, solivage), toit plat", null),
  p("224", "Couverture / étanchéité du couvert à voiture", null),
  p("214.1", "Pergola en bois (poteaux, poutres, chevrons)", null),
  p("224", "Arrêts de neige en acier galvanisé", 1037.4),
];

const HEIGHTS = [120, 200, 240, 320];

/** Hauteurs tenues : minimum par couche, somme des couches et des espaces égale à la hauteur demandée. */
function assertHeights(layers: CoupeLayer[], height: number) {
  const g = coupeGeometry(layers, { height, title: "Devis n° essai" });
  assert.equal(g.height, height);
  for (const layer of g.layers) assert.ok(layer.h >= 14, `${layer.key} : ${layer.h} px`);
  const last = g.layers[g.layers.length - 1];
  assert.equal(last.y + last.h, height);
  g.layers.forEach((layer, index) => {
    if (index > 0) assert.equal(layer.y, g.layers[index - 1].y + g.layers[index - 1].h + 2);
  });
  return g;
}

/** Aucune paire de textes de cote à moins de 18 px ; trait de rappel quand le texte est décalé de sa couche. */
function assertLabels(layers: CoupeLayer[], height: number) {
  const g = coupeGeometry(layers, { height, title: "Devis n° essai" });
  g.layers.forEach((layer, index) => {
    if (index > 0) assert.ok(layer.labelY - g.layers[index - 1].labelY >= 18 - 1e-9, `${height} px : ${layer.key}`);
    assert.ok(layer.labelY >= 9 && layer.labelY <= height - 9);
    assert.equal(layer.leader, Math.abs(layer.labelY - (layer.y + layer.h / 2)) > 0.5);
    // Planche : les lignes réservées à un texte (montant, libellé) ne touchent jamais celles du suivant ni ne sortent du dessin.
    const { note } = layer;
    if (index > 0) {
      const previous = g.layers[index - 1].note;
      assert.ok(note.y - previous.y >= previous.lines * 18 - 1e-9, `${height} px : ${layer.key} (note)`);
    }
    assert.ok(note.y - 9 >= -1e-9 && note.y - 9 + note.lines * 18 <= height + 1e-9, `${height} px : ${layer.key} (note dans le dessin)`);
    assert.equal(note.leader, Math.abs(note.y - (layer.y + layer.h / 2)) > 0.5);
  });
  return g;
}

test("MS 2026-002 : un seul groupe CFC, une couche par poste, dans l'ordre du devis", () => {
  const layers = coupeLayers({ positions: MS_2026_002, fallbackMaterial: "bois" });
  assert.equal(layers.length, 4);
  assert.ok(layers.every((layer) => layer.state === "compte" && layer.material === "bois"));
  assert.deepEqual(
    layers.map((layer) => layer.amount),
    [11328, 5439.8, 929.11, 1283.34],
  );
  assert.ok(hasCoupe(layers));
  const g = coupeGeometry(layers, { height: 320, title: "Devis n° 2026-002" });
  assert.equal(g.total, 18980.25);
  assert.equal(
    g.sentence,
    "Coupe du devis n° 2026-002 : 4 couches, CHF 18'980.25 HT. Couverture en tuiles plates à emboîtement terre cuite, CHF 11'328.00 ; " +
      "Lattage et contre-lattage épicéa/sapin pour tuiles à emboîtement, CHF 5'439.80 ; " +
      "Faîtage en tuiles faîtières demi-rondes terre cuite, CHF 929.11 ; Façon de rives avec tuiles virevents terre cuite, CHF 1'283.34.",
  );
  // HT accepté passé à la géométrie : il fait foi.
  assert.equal(coupeGeometry(layers, { height: 320, title: "Devis n° 2026-002", total: 18980.25 }).total, 18980.25);
});

test("deux couches voisines de même matière : hachure en sens opposé", () => {
  const layers = coupeLayers({ positions: MS_2026_002, fallbackMaterial: "bois" });
  assert.deepEqual(
    layers.map((layer) => layer.hatch),
    ["droite", "gauche", "droite", "gauche"],
  );
  const mixed = coupeLayers({
    positions: [p("224", "Couverture", 100), p("271", "Plâtrerie", 100), p("285", "Peinture", 100), p("251", "Sanitaire", 100)],
    fallbackMaterial: "bois",
  });
  // Couverture (bois), puis 271 et 285 (enduit, voisines), puis sanitaire (conduite).
  assert.deepEqual(
    mixed.map((layer) => [layer.material, layer.hatch]),
    [
      ["bois", "droite"],
      ["enduit", "droite"],
      ["enduit", "gauche"],
      ["conduite", "droite"],
    ],
  );
});

test("MS 2026-001 : groupes CFC 214 et 224, trois postes sans prix réunis en tireté", () => {
  const layers = coupeLayers({ positions: MS_2026_001, fallbackMaterial: "bois" });
  assert.deepEqual(
    layers.map((layer) => [layer.label, layer.amount, layer.state]),
    [
      ["CFC 214 Charpente", 184711.15, "compte"],
      ["CFC 224 Couverture", 25521.83, "compte"],
      ["À chiffrer (3 postes)", null, "a_chiffrer"],
    ],
  );
  const g = coupeGeometry(layers, { height: 320, title: "Devis n° 2026-001" });
  assert.equal(g.total, 210232.98);
  assert.match(g.sentence, /^Coupe du devis n° 2026-001 : 2 couches, CHF 210'232.98 HT\. CFC 214 Charpente, CHF 184'711.15 ; CFC 224 Couverture, CHF 25'521.83 ; À chiffrer \(3 postes\)\.$/);
  // Le tireté n'a pas d'épaisseur tirée d'un montant : 14 px.
  assert.equal(g.layers[2].h, 14);
});

test("postes sans prix et options non choisies : une ligne chacun jusqu'à deux, puis réunis", () => {
  const two = coupeLayers({
    positions: [p("224", "Couverture", 1000), p("214", "Charpente", 2000), p("214", "Couvert à voiture", null), p("224", "Pergola", null)],
    fallbackMaterial: "bois",
  });
  assert.deepEqual(
    two.filter((layer) => layer.state !== "compte").map((layer) => layer.label),
    ["À chiffrer : Couvert à voiture", "À chiffrer : Pergola"],
  );
  const options = coupeLayers({
    positions: [
      p("224", "Couverture", 1000),
      p("224", "Lattage", 500),
      p("224.2", "Fenêtre de toit", 1726.5, true),
      p("224", "Arrêts de neige", 300, true),
      p("224", "Chéneau", 373.5, true),
    ],
    fallbackMaterial: "bois",
  });
  assert.deepEqual(
    options.map((layer) => [layer.label, layer.amount, layer.state]),
    [
      ["Couverture", 1000, "compte"],
      ["Lattage", 500, "compte"],
      ["Options non choisies (3)", 2400, "option"],
    ],
  );
  // Option choisie par le client : comptée, pleine ; les autres restent en tireté.
  const chosen = coupeLayers({
    positions: [p("224", "Couverture", 1000), p("224", "Lattage", 500), p("224.2", "Fenêtre de toit", 1726.5, true), p("224", "Arrêts de neige", 300, true)],
    chosen: new Set([2]),
    fallbackMaterial: "bois",
  });
  assert.deepEqual(
    chosen.map((layer) => [layer.label, layer.state]),
    [
      ["Couverture", "compte"],
      ["Lattage", "compte"],
      ["Fenêtre de toit", "compte"],
      ["Option : Arrêts de neige", "option"],
    ],
  );
  assert.equal(coupeGeometry(chosen, { height: 200, title: "Devis n° essai" }).total, 3226.5);
  // Vignette : une seule ligne en tireté par genre.
  const vignette = coupeLayers({
    positions: [p("224", "Couverture", 1000), p("224", "Lattage", 500), p("214", "Couvert", null), p("214", "Pergola", null)],
    fallbackMaterial: "bois",
    maxLayers: 4,
  });
  assert.deepEqual(
    vignette.filter((layer) => layer.state !== "compte").map((layer) => layer.label),
    ["À chiffrer (2 postes)"],
  );
});

test("plus de 6 groupes : les plus lourds gardent leur rang, le reste dans « Autres »", () => {
  const positions = [
    p("211", "Maçonnerie", 9000),
    p("214", "Charpente", 100),
    p("221", "Fenêtres", 8000),
    p("222", "Ferblanterie", 200),
    p("224", "Couverture", 7000),
    p("225", "Étanchéité", 6000),
    p("271", "Plâtrerie", 5000),
    p("285", "Peinture", 300),
  ];
  const layers = coupeLayers({ positions, fallbackMaterial: "bois" });
  assert.deepEqual(
    layers.map((layer) => [layer.label, layer.amount]),
    [
      ["CFC 211 Maçonnerie et béton armé", 9000],
      ["CFC 221 Fenêtres et portes extérieures", 8000],
      ["CFC 224 Couverture", 7000],
      ["CFC 225 Étanchéité", 6000],
      ["CFC 271 Plâtrerie", 5000],
      ["Autres (3 groupes)", 600],
    ],
  );
  assert.equal(layers[5].material, "generique");
  const vignette = coupeLayers({ positions, fallbackMaterial: "bois", maxLayers: 4 });
  assert.deepEqual(
    vignette.map((layer) => layer.label),
    ["CFC 211 Maçonnerie et béton armé", "CFC 221 Fenêtres et portes extérieures", "CFC 224 Couverture", "Autres (5 groupes)"],
  );
  // Postes sans CFC : « Autres travaux » ; sans deux groupes, une couche par poste et « Autres (k postes) ».
  const flat = coupeLayers({ positions: [1, 2, 3, 4, 5, 6, 7].map((n) => p(null, `Poste ${n}`, n * 100)), fallbackMaterial: "enduit" });
  assert.equal(flat[flat.length - 1].label, "Autres (2 postes)");
  assert.equal(flat[0].material, "enduit");
  const grouped = coupeLayers({ positions: [p(null, "Divers", 100), p("224", "Couverture", 200)], fallbackMaterial: "bois" });
  assert.deepEqual(
    grouped.map((layer) => layer.label),
    ["Autres travaux", "CFC 224 Couverture"],
  );
});

test("minimum de 14 px et hauteur totale tenus à 120, 200, 240 et 320 px", () => {
  for (const positions of [MS_2026_001, MS_2026_002, MS_2026_003]) {
    for (const height of HEIGHTS) {
      assertHeights(coupeLayers({ positions, fallbackMaterial: "bois", maxLayers: height === 120 ? 4 : 6 }), height);
    }
  }
  // Épaisseur proportionnelle au HT au-dessus du minimum.
  const g = coupeGeometry(coupeLayers({ positions: MS_2026_003, fallbackMaterial: "bois" }), { height: 320, title: "Devis n° 2026-003" });
  assert.ok(g.layers[0].h > g.layers[1].h && g.layers[1].h > 14);
  assert.equal(g.total, 15910.84);
});

test("textes des cotes jamais à moins de 18 px, trait de rappel quand ils sont décalés", () => {
  for (const positions of [MS_2026_001, MS_2026_002, MS_2026_003]) {
    assertLabels(coupeLayers({ positions, fallbackMaterial: "bois", maxLayers: 4 }), 120);
    for (const height of [200, 240, 320]) assertLabels(coupeLayers({ positions, fallbackMaterial: "bois" }), height);
  }
  // MS 2026-003 en vignette : les deux dernières couches de 14 px ont des centres à 16 px, leurs textes sont rappelés.
  const vignette = assertLabels(coupeLayers({ positions: MS_2026_003, fallbackMaterial: "bois", maxLayers: 4 }), 120);
  assert.deepEqual(
    vignette.layers.map((layer) => layer.h),
    [71, 15, 14, 14],
  );
  assert.ok(vignette.layers[3].leader);
  // Quatre couches en tireté de suite.
  const dashed = coupeLayers({
    positions: [p("224", "Couverture", 1000), p("224", "Lattage", 500), p("224", "A", 10, true), p("224", "B", 10, true), p("224", "C", null), p("224", "D", null)],
    fallbackMaterial: "bois",
  });
  assert.equal(dashed.filter((layer) => layer.state !== "compte").length, 4);
  const g = assertLabels(dashed, 200);
  assert.ok(g.layers.slice(2).every((layer) => layer.h === 14));
  assert.ok(g.layers.some((layer) => layer.leader));
});

test("planche : le libellé a sa ligne sous le montant dès que deux lignes par couche tiennent dans la hauteur", () => {
  const layers = coupeLayers({ positions: MS_2026_002, fallbackMaterial: "bois" });
  // Fiche du devis au téléphone (200 px) : 4 × 36 px tiennent, chaque texte a au moins deux lignes.
  const phone = assertLabels(layers, 200);
  assert.deepEqual(
    phone.layers.map((layer) => layer.note.lines),
    [2, 2, 2, 2],
  );
  // Chantier signé au téléphone (240 px) et planches de 320 px : la couverture, épaisse, garde trois lignes (libellé sur deux).
  for (const height of [240, 320]) {
    const g = assertLabels(layers, height);
    assert.deepEqual(
      g.layers.map((layer) => layer.note.lines),
      [3, 2, 2, 2],
      `${height} px`,
    );
    assert.equal(g.layers[0].note.y, g.layers[0].y + g.layers[0].h / 2);
    assert.ok(!g.layers[0].note.leader);
  }
  // Montants seuls (vignette) : placement inchangé, une ligne chacun.
  const vignette = coupeGeometry(layers, { height: 120, title: "Devis" });
  assert.deepEqual(
    vignette.layers.map((layer) => layer.labelY),
    [29, 74, 93, 111],
  );
  // Trop de couches pour deux lignes chacune (10 × 36 > 320) : une ligne, libellé coupé à côté du montant, sauf là où l'écart
  // jusqu'au texte suivant laisse une deuxième ligne.
  const crowded = coupeLayers({
    positions: [
      ...["A", "B", "C", "D", "E", "F"].map((name, index) => p(`2${index}1`, `Poste ${name}`, 1000 * (index + 1))),
      p("224", "Option 1", 10, true),
      p("224", "Option 2", 10, true),
      p("224", "Sans prix 1", null),
      p("224", "Sans prix 2", null),
    ],
    fallbackMaterial: "bois",
  });
  assert.equal(crowded.length, 10);
  const g = assertLabels(crowded, 320);
  assert.ok(g.layers.slice(-4).every((layer) => layer.note.lines === 1));
  assert.ok(g.layers.some((layer) => layer.note.lines > 1));
});

test("une seule couche comptée : pas de coupe", () => {
  assert.equal(hasCoupe(coupeLayers({ positions: [p("224", "Couverture", 1000)], fallbackMaterial: "bois" })), false);
  assert.equal(hasCoupe(coupeLayers({ positions: [p("224", "Couverture", 1000), p("224", "Option", 10, true)], fallbackMaterial: "bois" })), false);
  assert.equal(hasCoupe(coupeLayers({ positions: [], fallbackMaterial: "bois" })), false);
});
