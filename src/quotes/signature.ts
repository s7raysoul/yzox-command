import { createHash, createHmac } from "node:crypto";
import { inflateSync } from "node:zlib";
import { SIGNATURE_MAX_BYTES } from "./client-space-rules";

// Signature tracée par le client dans l'espace du devis, et empreintes de la preuve d'acceptation. Serveur seulement.

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DATA_URL_PREFIX = "data:image/png;base64,";
// Une signature n'a pas besoin de plus : au-delà, l'image est refusée avant d'être décompressée.
const MAX_SIDE = 4000;

/**
 * Image de la signature reçue du navigateur (data URL PNG du canevas) : PNG valide, 200 Ko au plus, pas entièrement
 * transparente. Renvoie les octets du PNG, ou un message d'erreur pour le client.
 */
export function parseSignature(dataUrl: string): { png: Buffer } | { error: string } {
  const invalid = { error: "Signez dans le cadre prévu, avec le doigt ou la souris." };
  if (!dataUrl.startsWith(DATA_URL_PREFIX)) return invalid;
  const base64 = dataUrl.slice(DATA_URL_PREFIX.length);
  // Taille vérifiée avant le décodage : 4 caractères base64 pour 3 octets.
  if (base64.length > Math.ceil(SIGNATURE_MAX_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return { error: "La signature est trop lourde : effacez-la et signez à nouveau." };
  }
  const png = Buffer.from(base64, "base64");
  if (png.length > SIGNATURE_MAX_BYTES) return { error: "La signature est trop lourde : effacez-la et signez à nouveau." };
  const ink = pngHasInk(png);
  if (ink === null) return invalid;
  if (!ink) return { error: "Signez dans le cadre avant d'accepter." };
  return { png };
}

/**
 * Lit les blocs du PNG : null s'il est illisible ; sinon true si au moins un pixel n'est pas entièrement vide (le canevas
 * effacé est transparent : tous ses octets valent 0, et ses lignes filtrées aussi). Un format inattendu (autre que
 * RGBA 8 bits non entrelacé) est accepté sans ce contrôle.
 */
function pngHasInk(png: Buffer): boolean | null {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_MAGIC)) return null;
  let offset = 8;
  let header: { width: number; height: number; bitDepth: number; colorType: number; interlace: number } | null = null;
  const data: Buffer[] = [];
  let ended = false;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const start = offset + 8;
    if (start + length + 4 > png.length) return null;
    const chunk = png.subarray(start, start + length);
    if (type === "IHDR") {
      if (length !== 13) return null;
      header = { width: chunk.readUInt32BE(0), height: chunk.readUInt32BE(4), bitDepth: chunk[8], colorType: chunk[9], interlace: chunk[12] };
    } else if (type === "IDAT") {
      data.push(chunk);
    } else if (type === "IEND") {
      ended = true;
      break;
    }
    offset = start + length + 4;
  }
  if (!header || !ended || data.length === 0) return null;
  const { width, height } = header;
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return null;
  if (header.bitDepth !== 8 || header.colorType !== 6 || header.interlace !== 0) return true;

  const rowLength = width * 4 + 1;
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(data), { maxOutputLength: rowLength * height });
  } catch {
    return null;
  }
  if (raw.length !== rowLength * height) return null;
  for (let row = 0; row < height; row++) {
    const base = row * rowLength;
    // Premier octet de la ligne : le type de filtre, pas un pixel.
    for (let i = base + 1; i < base + rowLength; i++) if (raw[i] !== 0) return true;
  }
  return false;
}

export function sha256Hex(data: Buffer | string) {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Empreinte d'une donnée personnelle de la preuve (adresse IP, navigateur) : HMAC-SHA256 avec une clé dérivée
 * d'ENCRYPTION_KEY, pour qu'une adresse IP ne se retrouve pas en essayant toutes les adresses possibles ; SHA-256 simple
 * si la clé manque. La même valeur redonne la même empreinte : elle peut être comparée plus tard.
 */
export function proofHash(value: string) {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret) return sha256Hex(value);
  const key = createHash("sha256").update(`preuve-acceptation:${secret}`).digest();
  return createHmac("sha256", key).update(value).digest("hex");
}
