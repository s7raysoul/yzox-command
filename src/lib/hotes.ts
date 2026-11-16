// Hôtes de l'application et hôtes « client » (module pur, lu par src/proxy.ts, par la page du devis et par leurs tests).
//
// Chaque entreprise peut avoir sa propre adresse pour ses devis (par exemple devis.fs-carrelage.ch), qui mène au même site.
// Sur un tel hôte, le client ne doit rien voir d'Erigo : seuls le lien de son devis et ses fichiers répondent. On décide
// par l'hôte, sans lire la base : les hôtes de l'application sont connus d'avance (APP_URL, localhost, *.netlify.app,
// APP_HOSTS) ; tout autre hôte est un hôte « client ». Un domaine d'entreprise est ainsi fermé à tout sauf aux devis dès
// qu'il pointe vers le site, sans variable à toucher.
//
// Sécurité : si APP_URL n'est pas réglée, tout hôte est un hôte de l'application (comme avant) : oublier la variable ne
// peut pas enfermer l'équipe dehors.
//
// Hôte lu comme Next le lit pour les actions serveur (protection contre les requêtes d'un autre site) : la première valeur
// de x-forwarded-host, sinon host (node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/
// serverActions.md). Pas request.nextUrl.host : derrière un serveur, Next y met son propre nom (localhost:port), pas celui
// du navigateur. Un en-tête falsifié par le visiteur ne lui donne rien de plus : sur un hôte de l'application, tout lien de
// devis marche déjà, et l'application demande sa connexion.

/** Nom d'hôte seul, en minuscules, sans port ni point final ; null si vide. « [::1]:3000 » donne « [::1] ». */
export function nomDHote(valeur: string | null | undefined): string | null {
  const brut = valeur?.split(",")[0]?.trim().toLowerCase();
  if (!brut) return null;
  const hote = brut.startsWith("[") ? brut.slice(0, brut.indexOf("]") + 1) : brut.split(":")[0];
  return hote.replace(/\.$/, "") || null;
}

/** Hôte vu par le navigateur pour cette requête (x-forwarded-host, sinon host). */
export function hoteDeLaRequete(entetes: Headers): string | null {
  return nomDHote(entetes.get("x-forwarded-host")) ?? nomDHote(entetes.get("host"));
}

/** Hôte d'une adresse écrite dans une variable (« https://erigo.ch/ » ou « erigo.ch ») ; null si illisible. */
export function hoteDUneAdresse(adresse: string): string | null {
  const texte = adresse.trim();
  if (!texte) return null;
  try {
    return nomDHote(new URL(texte.includes("://") ? texte : `https://${texte}`).hostname);
  } catch {
    return null;
  }
}

/** Variables lues : APP_URL et APP_HOSTS (process.env par défaut, une liste donnée dans les tests). */
type Env = Record<string, string | undefined>;

const HOTES_LOCAUX = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Hôte de l'application : celui d'APP_URL, localhost, une adresse Netlify du site (*.netlify.app, aperçus de déploiement
 * compris) ou un hôte de la variable facultative APP_HOSTS (séparés par des virgules ou des espaces). Lu tel quel, sans la
 * règle « APP_URL absente » : sert aussi à refuser ces adresses comme adresse des devis d'une entreprise.
 */
export function estHoteDeLApplication(hote: string, env: Env = process.env): boolean {
  if (HOTES_LOCAUX.has(hote) || hote.endsWith(".netlify.app")) return true;
  if (env.APP_URL && hoteDUneAdresse(env.APP_URL) === hote) return true;
  return (env.APP_HOSTS ?? "").split(/[\s,]+/).some((autre) => autre !== "" && hoteDUneAdresse(autre) === hote);
}

export type EspaceDeLHote = { type: "application" } | { type: "client"; hote: string };

/** Espace servi sur cet hôte : l'application (tout, comme avant), ou un hôte client (le lien d'un devis seulement). */
export function espaceDeLHote(hote: string | null, env: Env = process.env): EspaceDeLHote {
  // APP_URL absente ou illisible : comportement d'avant, pour tous les hôtes.
  if (!env.APP_URL || !hoteDUneAdresse(env.APP_URL)) return { type: "application" };
  if (!hote || estHoteDeLApplication(hote, env)) return { type: "application" };
  return { type: "client", hote };
}
