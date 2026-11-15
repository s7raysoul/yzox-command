import assert from "node:assert/strict";
import { test } from "node:test";
import { ICONE_PIXELS_MAX, iconePossible, logoDansLeCarre } from "./icone";
import { iconeDuLogo } from "./icone-image";
import { imageSize } from "./logo";

/** Début d'un PNG (signature et en-tête IHDR) qui déclare ces dimensions : aucune image n'est fabriquée. */
function enTetePng(largeur: number, hauteur: number) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(largeur, 16);
  b.writeUInt32BE(hauteur, 20);
  return b;
}

test("icône : un logo déclaré géant dans son en-tête n'est jamais décodé (réponse « sans icône »)", async () => {
  const geant = imageSize(enTetePng(20_000, 20_000));
  assert.deepEqual([geant?.width, geant?.height, geant?.format], [20_000, 20_000, "png"]);
  assert.equal(iconePossible(geant!), false);
  const debut = Date.now();
  const reponse = await iconeDuLogo(geant!);
  assert.equal(reponse.status, 404);
  assert.equal(await reponse.text(), "");
  assert.ok(Date.now() - debut < 200, "aucun décodage");
  // À la limite et en dessous : possible.
  assert.equal(iconePossible({ width: 4000, height: 4000 }), true);
  assert.equal(iconePossible({ width: 4000, height: 4001 }), 4000 * 4001 <= ICONE_PIXELS_MAX);
  assert.equal(iconePossible({ width: 0, height: 10 }), false);
});

test("icône : le logo garde ses proportions dans le carré, avec sa marge", () => {
  assert.deepEqual(logoDansLeCarre({ width: 360, height: 120 }), { width: 137, height: 46 });
  assert.deepEqual(logoDansLeCarre({ width: 100, height: 400 }), { width: 34, height: 137 });
});
