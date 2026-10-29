import { headers } from "next/headers";

/** Adresse du site : APP_URL en production, sinon l'adresse de la requête (développement local). */
export async function siteUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = (h.get("x-forwarded-proto") ?? "http").split(",")[0].trim();
  return host ? `${proto}://${host}` : "";
}
