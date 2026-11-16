// Hôtes de l'application et hôtes « client » (module pur, lu par src/proxy.ts, par la page du devis et par leurs tests).
//
// Chaque entreprise peut avoir sa propre adresse pour ses devis (par exemple devis.fs-carrelage.ch), qui mène au même site.
// Sur un tel hôte, le client ne doit rien voir d'Erigo : seuls le lien de son devis et ses fichiers répondent. On décide
// par l'hôte, sans lire la base : les hôtes de l'application sont connus d'avance (APP_URL, le nom Netlify du site et ses
// aperçus, APP_HOSTS, et localhost hors production) ; tout autre hôte est un hôte « client ». Un domaine d'entreprise est
// ainsi fermé à tout sauf aux devis dès qu'il pointe vers le site, sans variable à toucher.
//
// Méfiance : l'en-tête host et l'en-tête x-forwarded-host arrivent du dehors, et un visiteur peut écrire ce qu'il veut dans
// x-forwarded-host. Lire une seule de ces valeurs lui permettrait d'ouvrir l'application complète sur le domaine d'une
// entreprise (en annonçant l'adresse de l'application), ou de faire signer la vérification pour un domaine qui ne mène pas
// au site. Une requête ne vient donc de l'application que si TOUTES les valeurs vues (host et chaque valeur de
// x-forwarded-host) sont des hôtes de l'application ; au moindre doute (valeur vide, illisible, mélange), c'est un hôte
// client, et un hôte client désigné par plusieurs valeurs différentes n'ouvre aucun devis. Next lit les mêmes en-têtes pour
// les actions serveur (node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/serverActions.md) ;
// request.nextUrl.host n'est pas lu : derrière un serveur, Next y met son propre nom (localhost:port).
//
// Sans APP_URL, tout hôte est un hôte de l'application (comme avant) : oublier la variable ne peut pas enfermer l'équipe
// dehors. Mais alors aucun lien ne part avec le domaine d'une entreprise et aucun domaine ne se vérifie
// (src/quotes/adresse-des-devis.ts, src/app/(app)/_adresse-devis/actions.ts) : un tel domaine ne reçoit aucun client.

/** Variables lues (une liste donnée dans les tests). */
export type VariablesHotes = { APP_URL?: string; APP_HOSTS?: string; SITE_NAME?: string; NODE_ENV?: string };

/**
 * Variables du moment. Chacune est aussi figée au build (next.config.ts, `env` : BUILD_APP_URL, BUILD_APP_HOSTS,
 * BUILD_SITE_NAME) pour le cas où le proxy tournerait là où les variables du site ne sont pas lues ; la valeur lue à
 * l'exécution passe d'abord. SITE_NAME : nom Netlify du site, fourni par Netlify au build et aux fonctions.
 */
export function variablesDesHotes(): VariablesHotes {
  return {
    APP_URL: process.env.APP_URL || process.env.BUILD_APP_URL || undefined,
    APP_HOSTS: process.env.APP_HOSTS || process.env.BUILD_APP_HOSTS || undefined,
    SITE_NAME: process.env.SITE_NAME || process.env.BUILD_SITE_NAME || undefined,
    NODE_ENV: process.env.NODE_ENV,
  };
}

const NOM = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

/**
 * Une valeur d'en-tête lue strictement : nom d'hôte (ou adresse IPv6 entre crochets) et port facultatif, en minuscules,
 * point final retiré. null si elle est vide ou illisible.
 */
export function nomDHote(valeur: string | null | undefined): string | null {
  const texte = valeur?.trim().toLowerCase();
  if (!texte) return null;
  const crochets = /^(\[[0-9a-f:.]+\])(?::\d{1,5})?$/.exec(texte);
  if (crochets) return crochets[1];
  const simple = /^([a-z0-9.-]+?)\.?(?::\d{1,5})?$/.exec(texte);
  return simple && NOM.test(simple[1]) ? simple[1] : null;
}

/**
 * Hôtes vus dans la requête (host et chaque valeur de x-forwarded-host, séparées par des virgules), sans doublon. null au
 * moindre doute : une valeur vide ou illisible, ou aucune valeur.
 */
export function hotesDeLaRequete(entetes: Headers): string[] | null {
  const valeurs = [entetes.get("host"), entetes.get("x-forwarded-host")].flatMap((v) => (v === null ? [] : v.split(",")));
  if (valeurs.length === 0) return null;
  const hotes = valeurs.map(nomDHote);
  if (hotes.some((h) => h === null)) return null;
  return [...new Set(hotes as string[])];
}

/** Le seul hôte que toutes les valeurs désignent ; null s'il y en a plusieurs, aucun, ou une valeur douteuse. */
export function hoteUnique(entetes: Headers): string | null {
  const hotes = hotesDeLaRequete(entetes);
  return hotes?.length === 1 ? hotes[0] : null;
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

/** Hôte d'APP_URL ; null si elle manque ou est illisible. */
export function hoteDeLAppUrl(env: VariablesHotes = variablesDesHotes()): string | null {
  return env.APP_URL ? hoteDUneAdresse(env.APP_URL) : null;
}

const HOTES_LOCAUX = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Hôte de l'application : celui d'APP_URL ; le nom Netlify du site (<site>.netlify.app) et ses aperçus de déploiement
 * (<quelque-chose>--<site>.netlify.app), seulement si SITE_NAME est connue ; un hôte de la variable facultative APP_HOSTS
 * (séparés par des virgules ou des espaces) ; localhost, 127.0.0.1 et [::1] seulement hors production. Lu sans la règle
 * « APP_URL absente ».
 */
export function estHoteDeLApplication(hote: string, env: VariablesHotes = variablesDesHotes()): boolean {
  if (HOTES_LOCAUX.has(hote)) return env.NODE_ENV !== "production";
  if (hoteDeLAppUrl(env) === hote) return true;
  const site = env.SITE_NAME?.trim().toLowerCase();
  if (site && /^[a-z0-9-]+$/.test(site)) {
    if (hote === `${site}.netlify.app`) return true;
    const avant = hote.endsWith(`--${site}.netlify.app`) ? hote.slice(0, -`--${site}.netlify.app`.length) : null;
    if (avant && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(avant)) return true;
  }
  return (env.APP_HOSTS ?? "").split(/[\s,]+/).some((autre) => autre !== "" && hoteDUneAdresse(autre) === hote);
}

/**
 * Espace servi : l'application (tout, comme avant), ou un hôte client (le lien d'un devis seulement). `hote` d'un hôte
 * client : le domaine que toutes les valeurs désignent, ou null au moindre doute (aucun devis ne s'y ouvre alors).
 */
export type EspaceDeLHote = { type: "application" } | { type: "client"; hote: string | null };

/** Espace d'une requête d'après ses en-têtes. */
export function espaceDesEntetes(entetes: Headers, env: VariablesHotes = variablesDesHotes()): EspaceDeLHote {
  // APP_URL absente ou illisible : comportement d'avant, pour tous les hôtes.
  if (!hoteDeLAppUrl(env)) return { type: "application" };
  const hotes = hotesDeLaRequete(entetes);
  if (hotes && hotes.every((h) => estHoteDeLApplication(h, env))) return { type: "application" };
  return { type: "client", hote: hotes?.length === 1 ? hotes[0] : null };
}

/** Espace d'une requête qui ne porte que ce nom d'hôte (dans host, sans x-forwarded-host). Pour les tests et les essais. */
export function espaceDeLHote(hote: string, env: VariablesHotes = variablesDesHotes()): EspaceDeLHote {
  return espaceDesEntetes(new Headers({ host: hote }), env);
}
