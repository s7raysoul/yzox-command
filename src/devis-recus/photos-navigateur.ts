import { PHOTOS_MAX, pdfDePhotos, type PdfDePhotos } from "./pdf-de-photos";

// Dans le navigateur seulement (écran du dépôt) : les photos choisies → réduites en JPEG → un seul PDF (pdf-de-photos.ts).
// Chaque photo est redessinée sur un canevas : sa plus grande longueur est ramenée à PHOTO_COTE_MAX pixels (l'IA ne lit pas
// plus fin), l'orientation du téléphone est appliquée, et les données de la photo (lieu, appareil) ne passent pas.

/** La plus grande longueur d'une photo réduite, en pixels. */
export const PHOTO_COTE_MAX = 2000;
const QUALITE = 0.85;

/**
 * Une photo redessinée en JPEG (plus grande longueur PHOTO_COTE_MAX, orientation appliquée) : rien de ses données (lieu GPS,
 * appareil, date) ne passe, le canevas ne garde que les pixels. Toute photo du lot passe par ici, même seule.
 */
export async function photoRedessinee(fichier: Blob): Promise<Uint8Array> {
  return enJpeg(fichier);
}

async function enJpeg(fichier: Blob): Promise<Uint8Array> {
  const image = await createImageBitmap(fichier, { imageOrientation: "from-image" });
  try {
    const k = Math.min(1, PHOTO_COTE_MAX / Math.max(image.width, image.height));
    const l = Math.max(1, Math.round(image.width * k));
    const h = Math.max(1, Math.round(image.height * k));
    const canevas = document.createElement("canvas");
    canevas.width = l;
    canevas.height = h;
    const ctx = canevas.getContext("2d");
    if (!ctx) throw new Error("Le navigateur ne sait pas redessiner la photo.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, l, h);
    ctx.drawImage(image, 0, 0, l, h);
    const blob = await new Promise<Blob | null>((ok) => canevas.toBlob(ok, "image/jpeg", QUALITE));
    if (!blob) throw new Error("La photo n'a pas pu être réduite.");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    image.close();
  }
}

/** Les photos d'un devis papier (dans l'ordre des pages) → un PDF prêt à déposer, ou un refus en mots. */
export async function photosEnPdf(fichiers: readonly Blob[]): Promise<PdfDePhotos> {
  if (fichiers.length > PHOTOS_MAX) return { refus: `${PHOTOS_MAX} photos au plus par devis : déposez-le en deux fois, ou en PDF.` };
  const jpeg: Uint8Array[] = [];
  for (const [n, f] of fichiers.entries()) {
    try {
      jpeg.push(await enJpeg(f));
    } catch {
      return { refus: `La photo ${n + 1} n'a pas pu être lue : reprenez-la, ou déposez-la seule.` };
    }
  }
  return pdfDePhotos(jpeg);
}
