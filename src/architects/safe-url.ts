import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Adresse proposée par le modèle (page source d'un e-mail) qu'on accepte d'ouvrir depuis le serveur :
 * http(s) uniquement, sans identifiants, vers un nom de domaine public (pas d'adresse IP ni de nom interne).
 */
export function isSafePublicUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || isIP(host.replace(/^\[|\]$/g, "")) !== 0) return false;
  return !(host === "localhost" || /\.(?:localhost|local|internal|lan|home|corp|test|invalid)$/.test(host));
}

/** Adresse publique dont le nom ne pointe pas vers le réseau interne (contrôle de chaque redirection). */
export async function isSafeToFetch(url: URL) {
  if (!isSafePublicUrl(url.href)) return false;
  try {
    const addresses = await lookup(url.hostname, { all: true });
    return addresses.length > 0 && addresses.every((a) => !isPrivateAddress(a.address));
  } catch {
    return false;
  }
}

/** Adresse IP privée, locale ou réservée (vérifiée après la résolution DNS du nom). */
export function isPrivateAddress(ip: string) {
  if (isIP(ip) === 6) {
    const v6 = ip.toLowerCase();
    if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
    return v6 === "::" || v6 === "::1" || /^(?:fc|fd|fe[89ab])/.test(v6);
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}
