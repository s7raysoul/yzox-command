import { cheminDevis } from "@/lib/chemins-client";

// Après la connexion, arriver là où l'on allait (module pur) : le proxy envoie un visiteur sans session à « /login?vers=<adresse> »,
// la page de connexion garde l'adresse dans le formulaire, et la connexion réussie y mène. Une seule fonction fait le tri
// (versSur), à chaque étape : seule une adresse interne de l'outil est acceptée, tout le reste retombe sur l'accueil. Aucune
// redirection ouverte, même encodée plusieurs fois.

/** Le paramètre de la page de connexion qui porte l'adresse demandée. */
export const PARAM_VERS = "vers";

/** Longueur au plus de l'adresse gardée (chemin et requête). */
export const VERS_MAX = 512;

const ACCUEIL = "/";
const BASE = "http://interne.invalid";

/** La page de connexion : « /login » et ce qui est dessous, rien d'autre (ni « /login. », ni « /loginx »). */
const CONNEXION = /^\/login(?:\/|$)/;

/**
 * Ce chemin est-il la page de connexion ? La seule règle, pour le proxy (qui la laisse s'afficher) comme pour versSur (qui ne
 * la prend jamais pour destination).
 */
export function estLaConnexion(chemin: string): boolean {
  return CONNEXION.test(chemin);
}

/** Jamais une destination : les routes d'API et de session, les fichiers de Next ou de Netlify, les pages neutres. */
const ROUTES_INTERDITES = /^\/(?:api|auth|mot-de-passe|_next|\.netlify|_lien-introuvable|_introuvable)(?:\/|$)/i;

/** Un fichier (dernier segment avec une extension : /sw.js, /manifest.webmanifest, /icon.png, /x.pdf) : jamais une page. */
const FICHIER = /\.[a-z0-9]{1,12}$/i;

/** Caractères de contrôle, espaces bruts et barre inverse : jamais dans l'adresse reçue (une espace y est encodée). */
const REFUSES_BRUTS = /[\x00-\x20\x7f\\]/;
/** Une fois décodée : ni caractère de contrôle ni barre inverse (une espace d'une recherche, « %20 », reste permise). */
const REFUSES_DECODES = /[\x00-\x1f\x7f\\]/;

/** Une forme de l'adresse qui ne peut pas désigner un autre site : « /… », sans « // » ni « /\ » au début. */
function formeSure(v: string, refuses: RegExp = REFUSES_BRUTS): boolean {
  return v.startsWith("/") && !v.startsWith("//") && !refuses.test(v);
}

/**
 * L'adresse où mener après la connexion : un chemin interne (« /chantiers/…?onglet=… »), sinon l'accueil. Refusé : tout ce qui
 * n'est pas une chaîne seule, trop long, sans « / » au début, « // » ou « \ », un schéma ou un hôte, des caractères de contrôle,
 * une forme décodée (jusqu'à trois fois) qui le deviendrait, la connexion, une route d'API, de session ou un fichier, une
 * adresse du client sous /devis. Le fragment (#…) n'est jamais gardé.
 */
export function versSur(brut: unknown): string {
  const v = Array.isArray(brut) ? (brut.length === 1 ? brut[0] : null) : brut;
  if (typeof v !== "string" || v.length === 0 || v.length > VERS_MAX || !formeSure(v)) return ACCUEIL;
  // Chaque forme décodée du chemin doit rester sûre (« /%2F%2Fautre.ch », « /%252F%252F… », « /%5Cautre.ch ») ; mal encodée :
  // refus. La requête, elle, ne mène nulle part ailleurs : sa forme brute suffit (une recherche « 100%25 », « a%5Cb » reste).
  let forme = v.split(/[?#]/, 1)[0];
  for (let i = 0; i < 3; i++) {
    let decodee: string;
    try {
      decodee = decodeURIComponent(forme);
    } catch {
      return ACCUEIL;
    }
    if (!formeSure(decodee, REFUSES_DECODES)) return ACCUEIL;
    if (decodee === forme) break;
    forme = decodee;
  }
  let url: URL;
  try {
    url = new URL(v, BASE);
  } catch {
    return ACCUEIL;
  }
  // Lue par le navigateur, l'adresse reste sur l'outil (aucun hôte, aucun schéma ne s'y glisse).
  if (url.origin !== BASE) return ACCUEIL;
  const chemin = url.pathname;
  // Chemin normalisé (« /a/../login » devient « /login ») : les interdits se jugent sur lui, décodé.
  let decode: string;
  try {
    decode = decodeURIComponent(chemin);
  } catch {
    return ACCUEIL;
  }
  if (!formeSure(chemin) || !formeSure(decode, REFUSES_DECODES) || estLaConnexion(decode.toLowerCase()) || ROUTES_INTERDITES.test(decode) || FICHIER.test(decode)) {
    return ACCUEIL;
  }
  // Les pages du client (sous /devis, hors la page de l'équipe) ne sont jamais une destination de l'outil.
  const devis = cheminDevis(decode);
  if (devis.type !== "hors-devis" && devis.type !== "equipe") return ACCUEIL;
  // « ; » encodé : Next envoie la destination d'une action dans « x-action-redirect: <adresse>;<sorte> », coupée au premier « ; ».
  const resultat = `${chemin}${url.search}`.replaceAll(";", "%3B");
  return resultat.length <= VERS_MAX && formeSure(resultat) ? resultat : ACCUEIL;
}

/** La page de connexion, avec l'adresse demandée quand elle est sûre et n'est pas l'accueil (« /login », sinon « /login?vers=… »). */
export function connexionVers(demandee: unknown): string {
  return connexion({ vers: versSur(demandee) });
}

/**
 * La session a été refusée par le serveur de connexion alors que le proxy la croyait valable (requireUser) : la page de
 * connexion, marquée, que le proxy laisse s'afficher même avec un jeton (pas de boucle). « refusee » : compte supprimé, session
 * révoquée ou expirée ; « indisponible » : le serveur de connexion n'a pas répondu (panne passagère : la session n'est pas
 * fermée, « Réessayer » y ramène). Le marqueur ne fait qu'afficher la page de connexion : il ne ferme aucune session.
 */
export const PARAM_SESSION = "session";
export const SESSIONS_REFUSEES = ["refusee", "indisponible"] as const;
export type SessionRefusee = (typeof SESSIONS_REFUSEES)[number];

export function sessionRefusee(brut: unknown): SessionRefusee | null {
  const v = Array.isArray(brut) ? (brut.length === 1 ? brut[0] : null) : brut;
  return (SESSIONS_REFUSEES as readonly unknown[]).includes(v) ? (v as SessionRefusee) : null;
}

export function connexionApresRefus(session: SessionRefusee, demandee: unknown): string {
  return connexion({ session, vers: versSur(demandee) });
}

function connexion({ session, vers }: { session?: SessionRefusee; vers: string }): string {
  const q = new URLSearchParams();
  if (session) q.set(PARAM_SESSION, session);
  if (vers !== ACCUEIL) q.set(PARAM_VERS, vers);
  const s = q.toString();
  return s ? `/login?${s}` : "/login";
}

/**
 * L'adresse demandée, posée par le proxy sur chaque requête de l'outil (jamais reçue du dehors : effacée avant), pour que
 * requireUser, qui ne connaît pas l'adresse, y ramène après la connexion.
 */
export const ENTETE_ADRESSE = "x-adresse-demandee";
