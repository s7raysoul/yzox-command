import assert from "node:assert/strict";
import { test } from "node:test";
import { lv95ToWgs84 } from "@/lib/swiss-coords";
import { lieuValide, nordSuisse, pixelMercator } from "./tuiles";

test("nord suisse : nul à Berne, tourné vers l'ouest à l'ouest de Berne (Genève −0,94°, Neuchâtel −0,37°)", () => {
  assert.ok(Math.abs(nordSuisse({ east: 2_600_000, north: 1_200_000 })) < 0.01);
  assert.ok(Math.abs(nordSuisse({ east: 2_500_000, north: 1_118_000 }) + 0.94) < 0.02);
  assert.ok(Math.abs(nordSuisse({ east: 2_561_000, north: 1_205_000 }) + 0.37) < 0.02);
  // Hors de Suisse : pas de rotation plutôt qu'un angle faux.
  assert.equal(nordSuisse({ east: 0, north: 0 }), 0);
});

test("rotation du contour : le nord suisse tourné de nordSuisse (sens des aiguilles d'une montre, comme rotate() en SVG) tombe sur le nord suisse de la photo", () => {
  // À Genève, loin de Berne : l'écart vaut près d'un degré, assez pour qu'un signe inversé se voie.
  for (const point of [{ east: 2_500_000, north: 1_118_000 }, { east: 2_561_000, north: 1_205_000 }, { east: 2_534_100, north: 1_156_440 }]) {
    const a = lv95ToWgs84(point.east, point.north)!;
    const b = lv95ToWgs84(point.east, point.north + 1000)!;
    // Où va, sur la photo (x à droite, y vers le bas), un pas vers le nord suisse : la direction à atteindre.
    const pa = pixelMercator(a.lat, a.lon, 18);
    const pb = pixelMercator(b.lat, b.lon, 18);
    const cible = Math.atan2(pb.x - pa.x, -(pb.y - pa.y));
    // Le dessin a le nord suisse en haut, (0, −1) ; rotate(θ) de SVG l'envoie en (sin θ, −cos θ).
    const theta = (nordSuisse(point) * Math.PI) / 180;
    const obtenu = Math.atan2(Math.sin(theta), Math.cos(theta));
    assert.ok(Math.abs(obtenu - cible) < 0.0005, `${point.east} : ${obtenu} pour ${cible}`);
    // Avec le signe inversé, l'écart serait du double de l'angle : le test le verrait.
    if (Math.abs(cible) > 0.003) assert.ok(Math.abs(-obtenu - cible) > 0.003);
  }
});

test("lieu valide : deux nombres finis, latitude d'au plus 85°, longitude d'au plus 180°", () => {
  assert.equal(lieuValide(46.5, 6.6), true);
  assert.equal(lieuValide(-85, 180), true);
  for (const [lat, lon] of [[null, 6.6], [46.5, undefined], [Number.NaN, 6.6], [46.5, Number.POSITIVE_INFINITY], [85.06, 6.6], [-90, 0], [46.5, 181]] as const) {
    assert.equal(lieuValide(lat, lon), false, `${lat}, ${lon}`);
  }
});

test("pixel Web Mercator : l'origine au coin nord-ouest, l'équateur et Greenwich au milieu du monde", () => {
  assert.deepEqual(pixelMercator(0, 0, 0), { x: 128, y: 128 });
  // Le bord nord du monde (85,0511° N) est la rangée 0 ; chaque zoom double la taille du monde.
  assert.ok(Math.abs(pixelMercator(85.05112878, -180, 3).y) < 0.01);
  const z17 = pixelMercator(46.5, 6.6, 17);
  const z18 = pixelMercator(46.5, 6.6, 18);
  assert.ok(Math.abs(z18.x - 2 * z17.x) < 1e-6 && Math.abs(z18.y - 2 * z17.y) < 1e-6);
});
