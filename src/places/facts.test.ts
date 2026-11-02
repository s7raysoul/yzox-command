import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildingCandidates, isPublicDomain, parcelFromIdentify, pickBuilding, simplifyRings, type ParcelFacts } from "./facts";

// Point publié du projet de Crissier (652d474a…).
const POINT = { east: 2534100, north: 1156430 };

// Réponse de la couche des parcelles au point de Crissier (§ 4.1 du cahier des charges, 1er novembre 2026).
const PARCEL_CRISSIER = {
  results: [
    {
      type: "Feature",
      featureId: 3372773,
      bbox: [2534080.0, 1156411.4, 2534135.4, 1156448.5],
      layerBodId: "ch.kantone.cadastralwebmap-farbe",
      layerName: "CadastralWebMap",
      id: 3372773,
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [2534080.0, 1156431.0], [2534082.1, 1156439.2], [2534082.2, 1156448.5], [2534108.2, 1156434.6], [2534114.6, 1156444.1],
            [2534116.1, 1156442.9], [2534113.6, 1156439.0], [2534135.4, 1156419.9], [2534129.0, 1156417.0], [2534115.4, 1156411.5],
            [2534114.6, 1156411.4], [2534109.8, 1156414.1], [2534094.9, 1156422.4], [2534088.4, 1156426.3], [2534080.0, 1156431.0],
          ],
        ],
      },
      properties: {
        ak: "VD",
        number: "952",
        identnd: "VD0129000000",
        egris_egrid: "CH207857113657",
        realestate_type: null,
        geoportal_url: "https://www.geo.vd.ch/?&mapresources=GEOVD_MENSURATION",
        label: "VD",
      },
    },
  ],
};

// Réponse du registre des bâtiments à 25 m du point (URL finale du § 4.2, format properties), sans les champs d'adresse ni
// de logement (rue, n°, NPA, localité, désignation des appartements).
const REGBL_CRISSIER = JSON.parse(readFileSync(new URL("./fixtures/regbl-crissier.json", import.meta.url), "utf8"));

/** La même réponse sans geometryFormat=geojson : les champs sous attributes. */
function asAttributes(json: { results: { properties: unknown }[] }) {
  return { results: json.results.map(({ properties, ...rest }) => ({ ...rest, attributes: properties })) };
}

test("parcelle : Crissier, n° 952, EGRID, canton, contour au décimètre", () => {
  const parcel = parcelFromIdentify(PARCEL_CRISSIER)!;
  assert.equal(parcel.number, "952");
  assert.equal(parcel.egrid, "CH207857113657");
  assert.equal(parcel.canton, "VD");
  assert.equal(parcel.point, "publie");
  assert.equal(parcel.rings.length, 1);
  assert.equal(parcel.rings[0].length, 15);
  assert.deepEqual(parcel.rings[0][0], [2534080, 1156431]);
  assert.equal(isPublicDomain(parcel), false);
});

test("parcelle : MultiPolygon, plusieurs morceaux et enclave, résultats vides", () => {
  const square = (x: number, size: number) => [[x, 0], [x + size, 0], [x + size, size], [x, size], [x, 0]];
  const multi = {
    results: [
      {
        geometry: { type: "MultiPolygon", coordinates: [[square(0, 10), square(2, 2)], [square(20, 5)]] },
        properties: { number: "1234", egris_egrid: "CH000", ak: "FR" },
      },
    ],
  };
  const parcel = parcelFromIdentify(multi)!;
  assert.equal(parcel.rings.length, 3);
  assert.equal(parcel.canton, "FR");
  assert.equal(parcelFromIdentify({ results: [] }), null);
  assert.equal(parcelFromIdentify(null), null);
  assert.equal(parcelFromIdentify({ results: [{ geometry: { type: "Point", coordinates: [1, 2] }, properties: { number: "1" } }] }), null);
});

test("parcelle : domaine public (route)", () => {
  const road: ParcelFacts = { number: "DP 1026", egrid: null, canton: "VD", rings: [], point: "publie" };
  assert.equal(isPublicDomain(road), true);
  assert.equal(isPublicDomain({ ...road, number: "dp1026" }), false);
  assert.equal(isPublicDomain({ ...road, number: "1026" }), false);
});

test("bâtiments : candidats de Crissier, au format properties comme attributes", () => {
  const candidates = buildingCandidates(REGBL_CRISSIER, POINT);
  assert.deepEqual(
    candidates.map((c) => [c.egid, c.distance_m, c.garea, c.gstat]),
    [
      ["280130025", 22.6, 8, 1004],
      ["780878", 3.9, 237, 1004],
    ],
  );
  const house = candidates.find((c) => c.egid === "780878")!;
  assert.equal(house.gwaerdath1, "2025-05-15");
  assert.equal(house.lparz, "952");
  // Aucune adresse gardée.
  assert.equal(JSON.stringify(candidates).includes("Rue de la Cure"), false);
  assert.deepEqual(buildingCandidates(asAttributes(REGBL_CRISSIER), POINT), candidates);
  assert.deepEqual(buildingCandidates({ results: [] }, POINT), []);
  assert.deepEqual(buildingCandidates("illisible", POINT), []);
});

test("bâtiments : choix (annexe écartée, même parcelle d'abord, 25 m au plus, un par EGID)", () => {
  const candidates = buildingCandidates(REGBL_CRISSIER, POINT);
  const house = pickBuilding(candidates, "CH207857113657")!;
  assert.equal(house.egid, "780878");
  assert.equal(house.distance_m, 3.9);
  // Seuls les champs de Building sont gardés en cache.
  assert.deepEqual(Object.keys(house).sort(), [
    "distance_m", "egid", "egrid", "ganzwhg", "gastw", "gbauj", "gbaup", "genh1", "genw1", "gkat", "gwaerdath1", "gwaerdatw1", "gwaerzh1", "gwaerzw1", "lparz",
  ]);
  // L'annexe de 8 m² est écartée, même seule.
  assert.equal(pickBuilding(candidates.filter((c) => c.egid === "280130025"), null), null);

  const base = candidates.find((c) => c.egid === "780878")!;
  const neighbour = { ...base, egid: "999", egrid: "CH-VOISINE", distance_m: 2.1 };
  // La parcelle du point l'emporte sur un bâtiment voisin plus proche…
  assert.equal(pickBuilding([neighbour, base], "CH207857113657")?.egid, "780878");
  // … et sans parcelle connue, le plus proche.
  assert.equal(pickBuilding([base, neighbour], null)?.egid, "999");
  // Rien au-delà de 25 m ; un bâtiment démoli (GSTAT 1007) est écarté ; surface inconnue gardée.
  assert.equal(pickBuilding([{ ...base, distance_m: 25.4 }], null), null);
  assert.equal(pickBuilding([{ ...base, gstat: 1007 }], null), null);
  assert.equal(pickBuilding([{ ...base, garea: null }], null)?.egid, "780878");

  // Plusieurs entrées du même bâtiment : un seul candidat.
  const twice = { results: [...REGBL_CRISSIER.results, { ...REGBL_CRISSIER.results[1], featureId: "780878_1" }] };
  assert.equal(buildingCandidates(twice, POINT).length, 2);
});

test("contour : arrondi au décimètre, simplifié au-delà de 400 sommets", () => {
  assert.deepEqual(simplifyRings([[[2534080.04, 1156431.06], [1, 2.25], [3, 4]]]), [[[2534080, 1156431.1], [1, 2.3], [3, 4]]]);
  // Un cercle de 100 m de rayon en 600 sommets, plus une enclave carrée.
  const circle: [number, number][] = Array.from({ length: 600 }, (_, i) => {
    const angle = (i / 600) * 2 * Math.PI;
    return [2500000 + 100 * Math.cos(angle), 1150000 + 100 * Math.sin(angle)];
  });
  circle.push(circle[0]);
  const hole: [number, number][] = [[2500000, 1150000], [2500010, 1150000], [2500010, 1150010], [2500000, 1150010], [2500000, 1150000]];
  const [outer, inner] = simplifyRings([circle, hole]);
  assert.ok(outer.length < 200, `${outer.length} sommets`);
  assert.ok(outer.length >= 4);
  assert.deepEqual(outer[0], outer[outer.length - 1]);
  // Chaque sommet gardé reste sur le cercle, à 0,5 m près.
  for (const [e, n] of outer) assert.ok(Math.abs(Math.hypot(e - 2500000, n - 1150000) - 100) < 0.1);
  assert.deepEqual(inner, hole);
  // Sous 400 sommets : rien n'est retiré.
  assert.equal(simplifyRings([circle.slice(0, 300)])[0].length, 300);
});
