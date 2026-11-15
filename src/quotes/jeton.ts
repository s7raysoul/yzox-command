import { createHash } from "node:crypto";

// Jeton du lien d'un devis (module léger, lu aussi par le proxy) : 32 octets en base64url, sans remplissage ; seule son
// empreinte est enregistrée en base.
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function hashAcceptToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
