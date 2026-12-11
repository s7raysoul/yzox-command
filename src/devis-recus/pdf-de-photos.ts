// Plusieurs photos d'un devis papier → un seul PDF, avant le dépôt (fait dans le navigateur, jamais sur le serveur). Module
// pur, sans réseau ni DOM : il reçoit des JPEG (le navigateur les a déjà réduits, photos-navigateur.ts) et les pose tels
// quels, une photo par page (DCTDecode : aucun recodage, aucun poids ajouté). Le PDF obtenu suit le chemin normal : seau
// privé sous son empreinte, puis la lecture.
//
// Le coût : l'IA lit une page de photo comme une image (environ 1 500 à 3 000 jetons d'entrée par page, comme des photos
// déposées une à une) ; il n'y a pas de texte à extraire, donc pas de lecture par tranches si la réponse est coupée.

/** Au plus tant de photos par devis. */
export const PHOTOS_MAX = 10;
/** Le PDF fait au plus le poids d'un fichier du seau (20 Mo). */
export const PDF_PHOTOS_MAX_OCTETS = 20 * 1024 * 1024;
/** La page : la largeur d'un A4 en points ; la hauteur suit la photo. */
const LARGEUR_PAGE = 595;

export type DimensionsJpeg = { largeur: number; hauteur: number; composantes: 1 | 3 };

/** Les dimensions d'un JPEG, lues dans son en-tête de trame (marqueur SOF) ; null si ce n'est pas un JPEG lisible. */
export function dimensionsJpeg(o: Uint8Array): DimensionsJpeg | null {
  if (o.length < 4 || o[0] !== 0xff || o[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= o.length) {
    if (o[i] !== 0xff) return null;
    const m = o[i + 1];
    if (m === 0xff) {
      i += 1;
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    const longueur = (o[i + 2] << 8) | o[i + 3];
    if (longueur < 2) return null;
    // SOF0 à SOF15, sauf DHT (C4), JPG (C8) et DAC (CC).
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 9 >= o.length) return null;
      const hauteur = (o[i + 5] << 8) | o[i + 6];
      const largeur = (o[i + 7] << 8) | o[i + 8];
      const composantes = o[i + 9];
      if (!largeur || !hauteur || (composantes !== 1 && composantes !== 3)) return null;
      return { largeur, hauteur, composantes };
    }
    if (m === 0xda || m === 0xd9) return null;
    i += 2 + longueur;
  }
  return null;
}

/** Un refus, en mots, ou le PDF. */
export type PdfDePhotos = { pdf: Uint8Array; pages: number } | { refus: string };

const ascii = (s: string) => new TextEncoder().encode(s);

/** Les photos (JPEG) → un PDF, une photo par page, dans l'ordre donné. */
export function pdfDePhotos(photos: readonly Uint8Array[]): PdfDePhotos {
  if (photos.length === 0) return { refus: "Aucune photo." };
  if (photos.length > PHOTOS_MAX) return { refus: `${PHOTOS_MAX} photos au plus par devis : déposez-le en deux fois, ou en PDF.` };
  const dims: DimensionsJpeg[] = [];
  for (const [n, p] of photos.entries()) {
    const d = dimensionsJpeg(p);
    if (!d) return { refus: `La photo ${n + 1} n'est pas une image lisible.` };
    dims.push(d);
  }
  const poidsPhotos = photos.reduce((t, p) => t + p.length, 0);
  if (poidsPhotos + 2000 * photos.length > PDF_PHOTOS_MAX_OCTETS) return { refus: "Les photos sont trop lourdes ensemble (20 Mo au plus) : prenez-en moins, ou réduisez-les." };

  // Les objets : 1 catalogue, 2 pages, puis pour chaque photo : page, contenu, image.
  const morceaux: Uint8Array[] = [];
  const positions: number[] = [];
  let taille = 0;
  const ecrire = (b: Uint8Array | string) => {
    const x = typeof b === "string" ? ascii(b) : b;
    morceaux.push(x);
    taille += x.length;
  };
  const objet = (num: number, corps: (string | Uint8Array)[]) => {
    positions[num] = taille;
    ecrire(`${num} 0 obj\n`);
    for (const c of corps) ecrire(c);
    ecrire("\nendobj\n");
  };
  ecrire("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  const nb = photos.length;
  const page = (k: number) => 3 + 3 * k;
  objet(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  objet(2, [`<< /Type /Pages /Count ${nb} /Kids [${photos.map((_, k) => `${page(k)} 0 R`).join(" ")}] >>`]);
  photos.forEach((p, k) => {
    const d = dims[k];
    const h = Math.round((LARGEUR_PAGE * d.hauteur) / d.largeur * 100) / 100;
    const contenu = `q ${LARGEUR_PAGE} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    objet(page(k), [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LARGEUR_PAGE} ${h}] /Resources << /XObject << /Im0 ${page(k) + 2} 0 R >> >> /Contents ${page(k) + 1} 0 R >>`]);
    objet(page(k) + 1, [`<< /Length ${contenu.length} >>\nstream\n${contenu}\nendstream`]);
    objet(page(k) + 2, [
      `<< /Type /XObject /Subtype /Image /Width ${d.largeur} /Height ${d.hauteur} /ColorSpace /${d.composantes === 1 ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.length} >>\nstream\n`,
      p,
      "\nendstream",
    ]);
  });
  const total = 3 + 3 * nb;
  const xref = taille;
  ecrire(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) ecrire(`${String(positions[i]).padStart(10, "0")} 00000 n \n`);
  ecrire(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  if (taille > PDF_PHOTOS_MAX_OCTETS) return { refus: "Les photos sont trop lourdes ensemble (20 Mo au plus) : prenez-en moins, ou réduisez-les." };
  const pdf = new Uint8Array(taille);
  let o = 0;
  for (const m of morceaux) {
    pdf.set(m, o);
    o += m.length;
  }
  return { pdf, pages: nb };
}
