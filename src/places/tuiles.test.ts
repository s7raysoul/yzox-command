import assert from "node:assert/strict";
import { test } from "node:test";
import { nordSuisse, pixelMercator } from "./tuiles";

test("nord suisse : nul à Berne, tourné vers l'ouest à l'ouest de Berne (Genève −0,94°, Neuchâtel −0,37°)", () => {
  assert.ok(Math.abs(nordSuisse({ east: 2_600_000, north: 1_200_000 })) < 0.01);
  assert.ok(Math.abs(nordSuisse({ east: 2_500_000, north: 1_118_000 }) + 0.94) < 0.02);
  assert.ok(Math.abs(nordSuisse({ east: 2_561_000, north: 1_205_000 }) + 0.37) < 0.02);
  // Hors de Suisse : pas de rotation plutôt qu'un angle faux.
  assert.equal(nordSuisse({ east: 0, north: 0 }), 0);
});

test("pixel Web Mercator : l'origine au coin nord-ouest, l'équateur et Greenwich au milieu du monde", () => {
  assert.deepEqual(pixelMercator(0, 0, 0), { x: 128, y: 128 });
  // Le bord nord du monde (85,0511° N) est la rangée 0 ; chaque zoom double la taille du monde.
  assert.ok(Math.abs(pixelMercator(85.05112878, -180, 3).y) < 0.01);
  const z17 = pixelMercator(46.5, 6.6, 17);
  const z18 = pixelMercator(46.5, 6.6, 18);
  assert.ok(Math.abs(z18.x - 2 * z17.x) < 1e-6 && Math.abs(z18.y - 2 * z17.y) < 1e-6);
});
