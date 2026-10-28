import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Chiffrement des secrets stockés en base (mots de passe d'envoi), avec la clé ENCRYPTION_KEY du serveur.
function key() {
  const raw = process.env.ENCRYPTION_KEY;
  const buffer = raw ? Buffer.from(raw, "base64") : null;
  if (!buffer || buffer.length !== 32) throw new Error("ENCRYPTION_KEY manquante ou invalide (32 octets en base64).");
  return buffer;
}

/** AES-256-GCM ; format stocké : iv.tag.texte, en base64. */
export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((b) => b.toString("base64")).join(".");
}

export function decryptSecret(stored: string) {
  const [iv, tag, encrypted] = stored.split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}
