import assert from "node:assert/strict";
import { test } from "node:test";
import { metersPerPixel, parcelCotes, parcelDrawing, parcelZoom } from "./parcel";

// Parcelle 952 de Crissier, réponse de geo.admin.ch (cadastralwebmap-farbe, 1er novembre 2026), au point publié du projet.
const CRISSIER: [number, number][][] = [
  [
    [2534080.0, 1156431.0],
    [2534082.1, 1156439.2],
    [2534082.2, 1156448.5],
    [2534108.2, 1156434.6],
    [2534114.6, 1156444.1],
    [2534116.1, 1156442.9],
    [2534113.6, 1156439.0],
    [2534135.4, 1156419.9],
    [2534129.0, 1156417.0],
    [2534115.4, 1156411.5],
    [2534114.6, 1156411.4],
    [2534109.8, 1156414.1],
    [2534094.9, 1156422.4],
    [2534088.4, 1156426.3],
    [2534080.0, 1156431.0],
  ],
];
const POINT = { east: 2534100, north: 1156430 };
// Crissier, 46,556° N.
const MPP_18 = metersPerPixel(18, 46.5559);

test("résolution des tuiles : 0,41 m par pixel au zoom 18 vers 46,5° N", () => {
  assert.ok(Math.abs(MPP_18 - 0.4106) < 0.001, String(MPP_18));
  assert.ok(Math.abs(metersPerPixel(17, 46.5559) - 2 * MPP_18) < 1e-9);
});

test("Crissier : surface 962 m², cotes d'encombrement 55 m et 37 m hors du contour", () => {
  const drawing = parcelDrawing(CRISSIER, { width: 512, height: 512, center: POINT, metersPerUnit: MPP_18 });
  assert.equal(drawing.area_m2, 962);
  assert.equal(drawing.cotes.bottom.label, "55 m");
  assert.equal(drawing.cotes.right.label, "37 m");
  assert.ok(Math.abs(drawing.width_m - 55.4) < 1e-6);
  assert.ok(Math.abs(drawing.height_m - 37.1) < 1e-6);

  // Points du chemin, pour situer les cotes.
  const numbers = [...drawing.path.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  const xs = numbers.filter((_, index) => index % 2 === 0);
  const ys = numbers.filter((_, index) => index % 2 === 1);
  assert.ok(drawing.cotes.bottom.y > Math.max(...ys), "cote du bas sous le contour");
  assert.ok(drawing.cotes.right.x > Math.max(...xs), "cote de droite à droite du contour");
  assert.equal(drawing.cotes.bottom.x1, Math.min(...xs));
  assert.equal(drawing.cotes.bottom.x2, Math.max(...xs));
  assert.equal(drawing.cotes.right.y1, Math.min(...ys));
  assert.equal(drawing.cotes.right.y2, Math.max(...ys));
});

test("même cadrage que la vue aérienne : point publié au centre, 0,41 m par unité, nord en haut, chemin fermé", () => {
  const drawing = parcelDrawing(CRISSIER, { width: 512, height: 400, center: POINT, metersPerUnit: MPP_18 });
  assert.equal(drawing.viewBox, "0 0 512 400");
  assert.deepEqual(drawing.point, { x: 256, y: 200 });
  assert.match(drawing.path, /^M[^MZ]+Z$/);
  // Premier sommet : 20 m à l'ouest et 1 m au nord du point.
  const [x, y] = drawing.path.slice(1).split("L")[0].split(" ").map(Number);
  assert.ok(Math.abs(x - (256 - 20 / MPP_18)) < 0.1);
  assert.ok(Math.abs(y - (200 - 1 / MPP_18)) < 0.1);
  // Le sommet le plus au nord est en haut (y le plus petit).
  const north = parcelDrawing([[[2534082.2, 1156448.5], [2534080, 1156431], [2534135.4, 1156419.9]]], { width: 512, height: 400, center: POINT, metersPerUnit: MPP_18 });
  const ys = north.path.slice(1, -1).split("L").map((pair) => Number(pair.split(" ")[1]));
  assert.equal(Math.min(...ys), ys[0]);
  // Le point de fermeture répété n'est pas redessiné : 14 sommets.
  assert.equal(drawing.path.split("L").length, 14);
});

test("enclave : anneau intérieur dans le même chemin (evenodd), surface retirée", () => {
  const outer: [number, number][] = [
    [2534000, 1156400],
    [2534100, 1156400],
    [2534100, 1156500],
    [2534000, 1156500],
    [2534000, 1156400],
  ];
  const hole: [number, number][] = [
    [2534040, 1156440],
    [2534060, 1156440],
    [2534060, 1156460],
    [2534040, 1156460],
    [2534040, 1156440],
  ];
  const drawing = parcelDrawing([outer, hole], { width: 512, height: 512, center: { east: 2534050, north: 1156450 }, metersPerUnit: 0.5 });
  assert.equal((drawing.path.match(/M/g) ?? []).length, 2);
  assert.equal((drawing.path.match(/Z/g) ?? []).length, 2);
  assert.equal(drawing.area_m2, 10000 - 400);
  assert.equal(drawing.cotes.bottom.label, "100 m");
  // Parcelle en deux morceaux (MultiPolygon aplati) : les deux surfaces s'additionnent.
  const second: [number, number][] = [
    [2534200, 1156400],
    [2534210, 1156400],
    [2534210, 1156410],
    [2534200, 1156410],
  ];
  assert.equal(parcelDrawing([outer, second], { width: 512, height: 512, center: { east: 2534050, north: 1156450 }, metersPerUnit: 0.5 }).area_m2, 10100);
});

test("cotes en mètres arrondis, milliers à la suisse", () => {
  const big: [number, number][] = [
    [2534000, 1156000],
    [2535240, 1156000],
    [2535240, 1156300],
    [2534000, 1156300],
  ];
  const drawing = parcelDrawing([big], { width: 512, height: 512, center: { east: 2534600, north: 1156150 }, metersPerUnit: 4 });
  assert.equal(drawing.cotes.bottom.label, "1'240 m");
  assert.equal(drawing.cotes.right.label, "300 m");
});

test("zoom : 18 pour Crissier, 17 ou 16 pour une parcelle de 400 m de côté", () => {
  assert.equal(parcelZoom(CRISSIER, { width: 320, height: 320 }, POINT), 18);
  // Cadre du téléphone (175 px) : la parcelle, centrée sur le point publié, ne tient plus au zoom 18.
  assert.equal(parcelZoom(CRISSIER, { width: 175, height: 175 }, POINT), 17);
  const square = (side: number): [number, number][][] => [
    [
      [POINT.east - side / 2, POINT.north - side / 2],
      [POINT.east + side / 2, POINT.north - side / 2],
      [POINT.east + side / 2, POINT.north + side / 2],
      [POINT.east - side / 2, POINT.north + side / 2],
    ],
  ];
  assert.equal(parcelZoom(square(400), { width: 512, height: 512 }, POINT), 16);
  assert.equal(parcelZoom(square(200), { width: 512, height: 512 }, POINT), 17);
  assert.equal(parcelZoom(square(160), { width: 512, height: 512 }, POINT), 18);
  assert.equal(parcelZoom([], { width: 320, height: 320 }, POINT), 18);
});

test("cotes : tracées quand la parcelle tient dans le cadre, omises quand elle déborde même au zoom 16", () => {
  const phone = { width: 163, height: 163 };
  const desktop = { width: 340, height: 320 };
  assert.equal(parcelCotes(CRISSIER, { width: 320, height: 320 }, POINT, 18), true);
  // Zoom 17 ou 18 choisi par parcelZoom : la parcelle tient, les cotes sont tracées.
  assert.equal(parcelCotes(CRISSIER, phone, POINT, parcelZoom(CRISSIER, phone, POINT)), true);
  // Encombrement de la parcelle 126 de Bretigny-sur-Morrens (48'506 m²), le point publié à son bord est : 294 m à l'ouest,
  // 5 m à l'est, 154 m au sud et 113 m au nord. Elle déborde des deux cadres même au zoom 16 : pas de cotes.
  const center = { east: 2539280, north: 1161200 };
  const bretigny: [number, number][][] = [
    [
      [center.east - 294.1, center.north - 153.6],
      [center.east + 4.7, center.north - 153.6],
      [center.east + 4.7, center.north + 113.2],
      [center.east - 294.1, center.north + 113.2],
    ],
  ];
  for (const frame of [phone, desktop]) {
    assert.equal(parcelZoom(bretigny, frame, center), 16);
    assert.equal(parcelCotes(bretigny, frame, center, 16), false);
  }
  // 300 m de côté autour du point : déborde au téléphone (268 m au zoom 16), tient sur ordinateur (558 m sur 525 m).
  const square: [number, number][][] = [
    [
      [POINT.east - 150, POINT.north - 150],
      [POINT.east + 150, POINT.north - 150],
      [POINT.east + 150, POINT.north + 150],
      [POINT.east - 150, POINT.north + 150],
    ],
  ];
  assert.equal(parcelCotes(square, phone, POINT, parcelZoom(square, phone, POINT)), false);
  assert.equal(parcelCotes(square, desktop, POINT, parcelZoom(square, desktop, POINT)), true);
});
