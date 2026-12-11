import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getDocumentProxy } from "unpdf";
import { dimensionsJpeg, pdfDePhotos, PHOTOS_MAX } from "./pdf-de-photos";

// Deux vraies photos du dépôt (images d'ambiance de l'application, aucune donnée de devis).
const photo = (nom: string) => new Uint8Array(readFileSync(`public/ambiance/${nom}.jpg`));

test("pdfDePhotos : une photo par page, dans l'ordre, sans recodage, lisible par un lecteur de PDF", async () => {
  const a = photo("charpente");
  const b = photo("menuiserie");
  const da = dimensionsJpeg(a)!;
  const db = dimensionsJpeg(b)!;
  assert.ok(da.largeur > 0 && da.hauteur > 0 && db.largeur > 0);
  const r = pdfDePhotos([a, b]);
  assert.ok("pdf" in r, "refus inattendu");
  assert.equal(r.pages, 2);
  // Les photos sont posées telles quelles : le PDF pèse leur poids, plus quelques centaines d'octets.
  assert.ok(r.pdf.length > a.length + b.length && r.pdf.length < a.length + b.length + 3000);
  const doc = await getDocumentProxy(r.pdf.slice());
  assert.equal(doc.numPages, 2);
  const p1 = await doc.getPage(1);
  const [, , l1, h1] = p1.view;
  assert.equal(Math.round(l1), 595);
  assert.ok(Math.abs(h1 - (595 * da.hauteur) / da.largeur) < 0.1, "la hauteur de la page suit la photo");
});

test("pdfDePhotos : bornes et refus en mots", () => {
  const a = photo("general");
  assert.deepEqual(pdfDePhotos([]), { refus: "Aucune photo." });
  const trop = pdfDePhotos(Array.from({ length: PHOTOS_MAX + 1 }, () => a));
  assert.ok("refus" in trop && /10 photos au plus/.test(trop.refus));
  const pasUneImage = pdfDePhotos([a, new TextEncoder().encode("pas une image")]);
  assert.ok("refus" in pasUneImage && /photo 2/.test(pasUneImage.refus));
  // Un poids total au-delà de 20 Mo : refusé (une fausse photo de 3 Mo, sept fois).
  const lourde = new Uint8Array(3 * 1024 * 1024);
  lourde.set(a.subarray(0, 4096));
  const r = pdfDePhotos(Array.from({ length: 7 }, () => lourde));
  assert.ok("refus" in r && /20 Mo/.test(r.refus));
});

test("dimensionsJpeg : lit l'en-tête de trame, refuse le reste", () => {
  // SOI, APP0 (longueur 16), SOF0 : 8 bits, 300 × 200, 3 composantes.
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0)];
  const sof = [0xff, 0xc0, 0x00, 0x11, 8, 0x00, 0xc8, 0x01, 0x2c, 3, ...new Array(9).fill(0)];
  assert.deepEqual(dimensionsJpeg(new Uint8Array([0xff, 0xd8, ...app0, ...sof])), { largeur: 300, hauteur: 200, composantes: 3 });
  assert.equal(dimensionsJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
  // Quatre composantes (CMYK) : refusé (le navigateur rend toujours du RVB).
  const cmyk = [...sof];
  cmyk[9] = 4;
  assert.equal(dimensionsJpeg(new Uint8Array([0xff, 0xd8, ...cmyk])), null);
});
