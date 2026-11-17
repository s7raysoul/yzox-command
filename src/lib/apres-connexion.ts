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

/** Jamais une destination : la connexion elle-même (boucle), les routes d'API et de session, les fichiers de Next ou de Netlify. */
const ROUTES_INTERDITES = /^\/(?:login|api|auth|mot-de-passe|_next|\.netlify|_lien-introuvable|_introuvable)(?:\/|$)/i;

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
  // Chaque forme décodée doit rester sûre (« /%2F%2Fautre.ch », « /%252F%252F… », « /%5Cautre.ch ») ; une forme mal encodée : refus.
  let forme = v;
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
  if (!formeSure(chemin) || !formeSure(decode, REFUSES_DECODES) || ROUTES_INTERDITES.test(decode) || FICHIER.test(decode)) return ACCUEIL;
  // Les pages du client (sous /devis, hors la page de l'équipe) ne sont jamais une destination de l'outil.
  const devis = cheminDevis(decode);
  if (devis.type !== "hors-devis" && devis.type !== "equipe") return ACCUEIL;
  const resultat = `${chemin}${url.search}`;
  return resultat.length <= VERS_MAX && formeSure(resultat) ? resultat : ACCUEIL;
}

/** La page de connexion, avec l'adresse demandée quand elle est sûre et n'est pas l'accueil (« /login », sinon « /login?vers=… »). */
export function connexionVers(demandee: string): string {
  const vers = versSur(demandee);
  return vers === ACCUEIL ? "/login" : `/login?${new URLSearchParams({ [PARAM_VERS]: vers }).toString()}`;
}
