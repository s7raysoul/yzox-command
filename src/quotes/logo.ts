import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { LOGO_BUCKET, MAX_LOGO_BYTES } from "./limits";

export type Logo = { data: Buffer; format: "png" | "jpg"; width: number; height: number };

/** Dimensions d'un PNG (en-tête IHDR) ou d'un JPEG (segment SOF) ; null si l'image est illisible. */
export function imageSize(data: Buffer): Logo | null {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) {
    return { data, format: "png", width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  if (data[0] !== 0xff || data[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) return null;
    const marker = data[offset + 1];
    const length = data.readUInt16BE(offset + 2);
    // SOF0 à SOF15, sauf DHT (C4), JPG (C8) et DAC (CC) : ils portent la hauteur puis la largeur.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { data, format: "jpg", width: data.readUInt16BE(offset + 7), height: data.readUInt16BE(offset + 5) };
    }
    offset += 2 + length;
  }
  return null;
}

/** Logo de l'entreprise pour ses devis (lu avec le client de l'utilisateur) ; un logo absent ou illisible est ignoré. */
export async function loadLogo(client: SupabaseClient<Database>, path: string | null) {
  if (!path) return null;
  const { data: blob } = await client.storage.from(LOGO_BUCKET).download(path);
  if (!blob || blob.size > MAX_LOGO_BYTES) return null;
  const logo = imageSize(Buffer.from(await blob.arrayBuffer()));
  return logo && logo.width > 0 && logo.height > 0 ? logo : null;
}
