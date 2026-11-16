import { hoteDUneAdresse, type VariablesHotes } from "@/lib/hotes";

// L'adresse Netlify du site (« mon-site.netlify.app »), vers laquelle l'enregistrement « devis » doit mener, pour le mode
// d'emploi de l'adresse des devis. Module pur : SITE_NAME (fourni par Netlify), sinon l'hôte d'APP_URL s'il est en
// .netlify.app ; null si on ne la connaît pas (le mode d'emploi dit alors où la trouver).
export function cibleNetlify(env: Pick<VariablesHotes, "SITE_NAME" | "APP_URL">): string | null {
  const site = env.SITE_NAME?.trim().toLowerCase();
  if (site && /^[a-z0-9-]+$/.test(site)) return `${site}.netlify.app`;
  const hote = env.APP_URL ? hoteDUneAdresse(env.APP_URL) : null;
  return hote && hote.endsWith(".netlify.app") ? hote : null;
}
