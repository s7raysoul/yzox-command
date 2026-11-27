import { EXTENSION_DU_TYPE, FICHIER_MAX_OCTETS, PHOTO_MAX_OCTETS, nomMontre, type ExtensionLue, type TypeLu } from "./depot";
import { md5 } from "./md5";

// Préparer un fichier déposé, dans le navigateur, avant tout envoi : son format, une photo HEIC convertie en JPEG quand le
// navigateur sait la lire, une photo trop lourde réduite (sous 5 Mo, sans la rendre illisible), puis son empreinte md5. Rien
// ne part vers le serveur ici. Les décisions (format, taille) sont pures et testées ; le dessin passe par le navigateur.

/** Le format d'un fichier d'après son type (ou, à défaut, son extension). */
export function formatDuFichier(type: string, nom: string): ExtensionLue | "heic" | null {
  const t = (type || "").toLowerCase();
  if (t in EXTENSION_DU_TYPE) return EXTENSION_DU_TYPE[t as TypeLu];
  if (t === "image/heic" || t === "image/heif") return "heic";
  const ext = (nom.split(".").pop() ?? "").toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "jpg" || ext === "jpeg") return "jpg";
  if (ext === "png") return "png";
  if (ext === "webp") return "webp";
  if (ext === "heic" || ext === "heif") return "heic";
  return null;
}

/** Le plus long côté d'une photo envoyée : assez pour lire une facture (l'IA réduit elle-même au-delà de 2576 px). */
export const COTE_MAX_PX = 2576;

/** Les dimensions d'une photo réduite : le plus long côté à `max` au plus, les proportions gardées. */
export function dimensionsReduites(largeur: number, hauteur: number, max = COTE_MAX_PX): { largeur: number; hauteur: number } {
  const plusLong = Math.max(largeur, hauteur);
  if (plusLong <= max) return { largeur, hauteur };
  const k = max / plusLong;
  return { largeur: Math.max(1, Math.round(largeur * k)), hauteur: Math.max(1, Math.round(hauteur * k)) };
}

/** Faut-il redessiner une photo ? HEIC (l'IA ne la lit pas), trop lourde, ou trop grande. */
export const aRedessiner = (format: string, octets: number, largeur: number, hauteur: number) =>
  format === "heic" || octets > PHOTO_MAX_OCTETS || Math.max(largeur, hauteur) > COTE_MAX_PX;

export type FichierPrepare = { ok: true; nom: string; blob: Blob; type: TypeLu; ext: ExtensionLue; md5: string; reduite: boolean };
export type FichierRefuse = { ok: false; nom: string; raison: string };

export const REFUS_FORMAT = "Format non lu : déposez un PDF ou une photo (JPEG, PNG, WebP).";
export const REFUS_HEIC = "Photo HEIC que ce navigateur ne sait pas convertir : envoyez-la depuis l'iPhone (Safari la convertit), ou réglez l'appareil photo sur « Le plus compatible ».";
export const REFUS_PDF_LOURD = "PDF trop lourd (plus de 20 Mo) : exportez-le à nouveau, ou déposez seulement les pages de la facture.";
export const REFUS_PHOTO = "Cette photo n'a pas pu être préparée : reprenez-la, puis déposez-la.";
export const REFUS_VIDE = "Fichier vide.";

async function dessinerEnJpeg(largeur: number, hauteur: number, image: ImageBitmap): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = largeur;
  canvas.height = hauteur;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("dessin impossible");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, largeur, hauteur);
  ctx.drawImage(image, 0, 0, largeur, hauteur);
  // Qualité 0.85, puis 0.75 si c'est encore trop lourd : le texte d'une facture reste net.
  for (const qualite of [0.85, 0.75, 0.65]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", qualite));
    if (blob && blob.size <= PHOTO_MAX_OCTETS) return blob;
  }
  throw new Error("trop lourde");
}

/** Prépare un fichier choisi ou glissé : refusé avec une phrase, ou prêt à envoyer avec son empreinte. */
export async function preparerFichier(fichier: File): Promise<FichierPrepare | FichierRefuse> {
  const nom = nomMontre(fichier.name);
  if (fichier.size === 0) return { ok: false, nom, raison: REFUS_VIDE };
  const format = formatDuFichier(fichier.type, fichier.name);
  if (!format) return { ok: false, nom, raison: REFUS_FORMAT };
  if (format === "pdf") {
    if (fichier.size > FICHIER_MAX_OCTETS) return { ok: false, nom, raison: REFUS_PDF_LOURD };
    return { ok: true, nom, blob: fichier, type: "application/pdf", ext: "pdf", md5: md5(new Uint8Array(await fichier.arrayBuffer())), reduite: false };
  }
  let image: ImageBitmap | null = null;
  try {
    image = await createImageBitmap(fichier);
  } catch {
    image = null;
  }
  if (!image) return { ok: false, nom, raison: format === "heic" ? REFUS_HEIC : REFUS_PHOTO };
  try {
    if (format !== "heic" && !aRedessiner(format, fichier.size, image.width, image.height)) {
      const type = format === "jpg" ? "image/jpeg" : format === "png" ? "image/png" : "image/webp";
      return { ok: true, nom, blob: fichier, type, ext: format, md5: md5(new Uint8Array(await fichier.arrayBuffer())), reduite: false };
    }
    const { largeur, hauteur } = dimensionsReduites(image.width, image.height);
    const jpeg = await dessinerEnJpeg(largeur, hauteur, image);
    return { ok: true, nom, blob: jpeg, type: "image/jpeg", ext: "jpg", md5: md5(new Uint8Array(await jpeg.arrayBuffer())), reduite: true };
  } catch {
    return { ok: false, nom, raison: REFUS_PHOTO };
  } finally {
    image.close();
  }
}
