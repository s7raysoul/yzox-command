import assert from "node:assert/strict";
import { test } from "node:test";
import { ICONE_PIXELS_MAX, iconePossible, logoDansLeCarre } from "./icone";
import { ECHEC_RETENU_MS, iconeDuLogo } from "./icone-image";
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

// Petites images réelles (40 × 20 px), écrites ici : un PNG orangé et un JPEG bleu.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAMElEQVRIiWM45MgzIIhh1GLH0aA+NJq4eEazk+NoAXJotMjkGa0kHEerRZ7hXy0CAPufTw5L/GTfAAAAAElFTkSuQmCC", "base64");
const JPEG = Buffer.from(
  "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAUACgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAYH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AnwDWEsAAAAAAAAAA/9k=",
  "base64",
);

/** Réponse attendue de la route : une image PNG, ou « sans icône » ; jamais une erreur. */
async function verifier(reponse: Response, nom: string) {
  assert.ok(reponse.status === 200 || reponse.status === 404, `${nom} : ${reponse.status}`);
  if (reponse.status === 200) assert.equal(reponse.headers.get("content-type"), "image/png", nom);
  return reponse.status;
}

test("icône : un PNG et un JPEG réels sont lus (dimensions de l'en-tête) et dessinés en PNG", async () => {
  for (const [nom, donnees, format] of [["PNG", PNG, "png"], ["JPEG", JPEG, "jpg"]] as const) {
    const logo = imageSize(donnees);
    assert.deepEqual([logo?.width, logo?.height, logo?.format], [40, 20, format], nom);
    assert.equal(await verifier(await iconeDuLogo(logo!), nom), 200, nom);
  }
});

test("icône : un logo tronqué, ou dont l'en-tête annonce moins que la réalité, ne fait jamais répondre 500", async () => {
  const tronque = imageSize(PNG.subarray(0, 60));
  assert.ok(tronque, "en-tête lisible");
  await verifier(await iconeDuLogo(tronque!), "PNG tronqué");
  const jpegTronque = imageSize(JPEG.subarray(0, 200));
  if (jpegTronque) await verifier(await iconeDuLogo(jpegTronque), "JPEG tronqué");
  const menteur = Buffer.from(PNG);
  menteur.writeUInt32BE(4, 16); // l'en-tête annonce 4 × 2 px pour une image de 40 × 20
  menteur.writeUInt32BE(2, 20);
  await verifier(await iconeDuLogo(imageSize(menteur)!), "en-tête trop petit");
});

test("icône : un dessin qui échoue donne « sans icône », et l'échec est retenu (jamais retenté à chaque appel)", async () => {
  const logo = imageSize(Buffer.concat([PNG, Buffer.from("autre contenu, autre empreinte")]))!;
  let essais = 0;
  const casse = async () => {
    essais += 1;
    throw new Error("image abîmée");
  };
  const erreurs = console.error;
  console.error = () => {};
  try {
    for (let i = 0; i < 3; i += 1) assert.equal((await iconeDuLogo(logo, casse)).status, 404);
  } finally {
    console.error = erreurs;
  }
  assert.equal(essais, 1);
});

test("icône : un échec du dessin est retenu dix minutes, puis retenté ; un succès est gardé sans limite", async () => {
  const logo = imageSize(Buffer.concat([PNG, Buffer.from("échec passager, empreinte à part")]))!;
  let heure = 1_000_000;
  const maintenant = () => heure;
  let essais = 0;
  let enPanne = true;
  const dessin = async () => {
    essais += 1;
    if (enPanne) throw new Error("moteur pas prêt");
    return new Uint8Array([137, 80, 78, 71]).buffer;
  };
  const erreurs = console.error;
  console.error = () => {};
  try {
    assert.equal((await iconeDuLogo(logo, dessin, maintenant)).status, 404);
    enPanne = false;
    heure += ECHEC_RETENU_MS - 1;
    assert.equal((await iconeDuLogo(logo, dessin, maintenant)).status, 404, "encore retenu");
    assert.equal(essais, 1);
    heure += 1;
    assert.equal((await iconeDuLogo(logo, dessin, maintenant)).status, 200, "retenté après dix minutes");
    assert.equal(essais, 2);
    heure += 1000 * ECHEC_RETENU_MS;
    enPanne = true;
    assert.equal((await iconeDuLogo(logo, dessin, maintenant)).status, 200, "succès gardé");
    assert.equal(essais, 2);
  } finally {
    console.error = erreurs;
  }
});
