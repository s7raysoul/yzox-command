// « next/… » n'est chargé qu'au moment de s'en servir, jamais en tête de fichier : ce module est aussi chargé par les tâches de
// fond de Netlify (netlify/functions, hors de Next), qui ne démarrent pas si un module de Next est importé au chargement
// (panne du 19.11.2026 ; src/jobs/fonctions-sans-next.test.ts le vérifie).

/** Adresse du site : APP_URL en production, sinon l'adresse de la requête (développement local). */
export async function siteUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const { headers } = await import("next/headers");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = (h.get("x-forwarded-proto") ?? "http").split(",")[0].trim();
  return host ? `${proto}://${host}` : "";
}
