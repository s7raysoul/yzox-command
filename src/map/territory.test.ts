import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cantonMarks, communeKey, communeMarks, communePlace, fromTuple, pointTone, spreadMarks, toTuple, topCommunes, type AreaMark, type MapPoint } from "./territory";

const TODAY = "2026-11-01";

// Les 260 communes qui ont un chantier pertinent (base locale du 1er novembre 2026, 30 derniers jours, score 2 au moins).
const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/communes-2026-11-01.json", import.meta.url), "utf8")) as {
  marks: (AreaMark & { canton: string })[];
};

let n = 0;
function point(fields: Partial<MapPoint> = {}): MapPoint {
  n += 1;
  return { id: `p${n}`, heading: "Projet", commune: "Crissier", canton: "VD", kind: "enquete", lat: 46.55, lon: 6.58, score: 2, windowEnd: null, ...fields };
}

/** Web Mercator, tuiles de 256 px : pixels au zoom donné. */
function projector(zoom: number) {
  const scale = 256 * 2 ** zoom;
  return (lat: number, lon: number) => {
    const sin = Math.sin((lat * Math.PI) / 180);
    return { x: ((lon + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
  };
}

test("territoire : tuple aller et retour", () => {
  const p = point({ id: "abc", heading: "Villa", commune: null, score: null, windowEnd: "2026-11-05", kind: "appel_offres" });
  assert.deepEqual(toTuple(p), ["abc", "Villa", null, "VD", "appel_offres", 46.55, 6.58, null, "2026-11-05"]);
  assert.deepEqual(fromTuple(toTuple(p)), p);
});

test("territoire : une marque par commune, graphies réunies, drapeaux à 7 jours et du jour", () => {
  const marks = communeMarks(
    [
      point({ commune: "Genève", canton: "GE", lat: 46.2, lon: 6.14 }),
      point({ commune: " Genève", canton: "GE", lat: 46.22, lon: 6.16 }),
      point({ commune: "Geneve", canton: "GE", lat: 46.21, lon: 6.15, windowEnd: "2026-11-08" }),
      point({ commune: "Genève", canton: "GE", score: 1 }),
      point({ commune: "Lancy", canton: "GE", windowEnd: TODAY }),
      point({ commune: "Lancy", canton: "GE", windowEnd: "2026-10-31" }),
      point({ commune: "Corcelles", canton: "NE", windowEnd: "2026-11-09" }),
      point({ commune: "Corcelles", canton: "VD" }),
      point({ commune: null }),
      point({ commune: "Moudon", score: null }),
    ],
    TODAY,
  );
  const byKey = new Map(marks.map((m) => [m.key, m]));
  assert.deepEqual([...byKey.keys()].sort(), ["GE:geneve", "GE:lancy", "NE:corcelles", "VD:corcelles"]);
  const geneve = byKey.get("GE:geneve")!;
  assert.equal(geneve.label, "Genève");
  assert.equal(geneve.relevant, 3);
  assert.ok(Math.abs(geneve.lat - 46.21) < 1e-9 && Math.abs(geneve.lon - 6.15) < 1e-9);
  assert.deepEqual([geneve.closingSoon, geneve.closingToday], [true, false]);
  assert.deepEqual([byKey.get("GE:lancy")!.closingSoon, byKey.get("GE:lancy")!.closingToday], [true, true]);
  assert.deepEqual([byKey.get("NE:corcelles")!.closingSoon, byKey.get("NE:corcelles")!.closingToday], [false, false]);
  assert.equal(communeKey("Bussigny (VD)"), "bussigny");
  assert.equal(communeKey("Grand-Lancy"), "grand lancy");
});

test("territoire : le canton n'est écrit qu'une fois à côté d'une commune", () => {
  assert.equal(communePlace("Carouge (GE)", "GE"), "Carouge, GE");
  assert.equal(communePlace("Saint-Sulpice (VD)", "VD"), "Saint-Sulpice, VD");
  assert.equal(communePlace("Cugy(VD) ", "VD"), "Cugy, VD");
  assert.equal(communePlace("Lancy", "GE"), "Lancy, GE");
  // Une autre parenthèse n'est pas un canton répété : elle reste.
  assert.equal(communePlace("Forel (Lavaux)", "VD"), "Forel (Lavaux), VD");
  assert.equal(communePlace("Genève (Ville)", "GE"), "Genève (Ville), GE");
  // Le suffixe d'un autre canton reste lui aussi (la graphie publiée fait foi).
  assert.equal(communePlace("Hauterive (NE)", "FR"), "Hauterive (NE), FR");
});

test("territoire : marques par canton, 4 sur la fixture (GE 405, VD 243, FR 157, NE 95)", () => {
  assert.equal(FIXTURE.marks.length, 260);
  assert.equal(FIXTURE.marks.filter((m) => m.closingSoon).length, 117);
  assert.equal(FIXTURE.marks.filter((m) => m.closingToday).length, 31);
  // Chaque marque de commune redevient ses chantiers pertinents, à sa position.
  const points = FIXTURE.marks.flatMap((m) =>
    Array.from({ length: m.relevant }, () => point({ commune: m.label, canton: m.canton, lat: m.lat, lon: m.lon })),
  );
  const cantons = cantonMarks(points, TODAY);
  assert.deepEqual(
    cantons.map((m) => [m.label, m.relevant]).sort((a, b) => Number(b[1]) - Number(a[1])),
    [
      ["GE", 405],
      ["VD", 243],
      ["FR", 157],
      ["NE", 95],
    ],
  );
  assert.equal(communeMarks(points, TODAY).length, 260);
});

test("territoire : dédoublonnage à 32 px au zoom 10, la commune la plus chargée de chaque grappe gardée", () => {
  const project = projector(10);
  const kept = spreadMarks(FIXTURE.marks, project);
  assert.ok(kept.length > 0 && kept.length < 260);
  const at = (m: AreaMark) => project(m.lat, m.lon);
  for (let i = 0; i < kept.length; i++) {
    for (let j = i + 1; j < kept.length; j++) {
      const [a, b] = [at(kept[i]), at(kept[j])];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 32, `${kept[i].label} et ${kept[j].label} à moins de 32 px`);
    }
  }
  // Toute marque écartée a, à moins de 32 px, une marque gardée au moins aussi chargée.
  const keptKeys = new Set(kept.map((m) => m.key));
  for (const mark of FIXTURE.marks.filter((m) => !keptKeys.has(m.key))) {
    const p = at(mark);
    assert.ok(
      kept.some((k) => k.relevant >= mark.relevant && Math.hypot(at(k).x - p.x, at(k).y - p.y) < 32),
      `${mark.label} écartée sans voisine plus chargée`,
    );
  }
  assert.equal(kept[0].label, "Genève");
  // Au zoom 13, les communes s'écartent : il en reste davantage.
  assert.ok(spreadMarks(FIXTURE.marks, projector(13)).length > kept.length);
});

test("territoire : teinte des points", () => {
  assert.equal(pointTone(point({ score: 3, windowEnd: TODAY }), TODAY), "signal");
  assert.equal(pointTone(point({ score: 2, windowEnd: "2026-11-08" }), TODAY), "signal");
  assert.equal(pointTone(point({ score: 2, windowEnd: "2026-11-09" }), TODAY), "ink");
  assert.equal(pointTone(point({ score: 2, windowEnd: "2026-10-31" }), TODAY), "ink");
  assert.equal(pointTone(point({ score: 2, windowEnd: null }), TODAY), "ink");
  assert.equal(pointTone(point({ score: 1, windowEnd: TODAY }), TODAY), "faint");
  assert.equal(pointTone(point({ score: null }), TODAY), "faint");
});

test("territoire : communes les plus actives, 8 au plus", () => {
  const top = topCommunes(FIXTURE.marks);
  assert.equal(top.length, 8);
  assert.equal(top[0].label, "Genève");
  assert.ok(top.every((m, i) => i === 0 || top[i - 1].relevant >= m.relevant));
  assert.equal(topCommunes(FIXTURE.marks, 3).length, 3);
});
