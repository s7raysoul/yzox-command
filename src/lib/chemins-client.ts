// Adresses du client sous /devis (module pur, lu par src/proxy.ts et ses tests). Un client qui recopie mal le lien de son
// devis ne doit jamais voir l'outil (ni la connexion de l'équipe, ni sa page introuvable) : toute adresse qui commence par
// « /devis », quelle que soit la casse, et qui n'est ni un lien de devis bien formé ni une page de l'équipe, va à la page
// neutre « Ce lien n'est plus valable », en 404. Décidé sur la seule forme de l'adresse : un lien bien formé dont le jeton
// n'existe pas reçoit la même page de la page du devis elle-même (en 200, comme avant le lot 9).
import { TOKEN_RE } from "@/quotes/jeton";

/**
 * En-tête de requête posé par le proxy sur toute adresse du client (et retiré de toute requête en toute première ligne du
 * proxy, même envoyé par le navigateur) : la page introuvable générale (src/app/not-found.tsx), que Next glisse aussi,
 * invisible, dans les données de chaque page, rend alors la page neutre du client, avec son titre et ses couleurs, au lieu
 * de celle de l'outil. Rien d'Erigo n'arrive ainsi chez le client.
 */
export const ENTETE_ESPACE_CLIENT = "x-espace-client";

/**
 * Adresse interne de la page neutre : elle ne correspond à aucune route (dossier privé « _ »), Next sert donc la page
 * introuvable racine en 404, dans un document complet (langue, titre). Un notFound() levé par une page donnerait, dans cette
 * version de Next, un document d'erreur vide (<html id="__next_error__">, sans langue ni titre) rempli plus tard par le
 * JavaScript.
 */
export const LIEN_INTROUVABLE = "/_lien-introuvable";

/** Pages de l'équipe sous /devis (groupe (app)) : elles restent derrière la connexion. */
const PAGES_EQUIPE = new Set(["/devis/nouveau"]);

/** Fichiers d'un lien de devis, chacun vérifie lui-même le jeton (PDF envoyé, balise de consultation, icône au logo). */
const FICHIERS = new Set(["pdf", "vue", "icone"]);

/**
 * Icônes que les navigateurs demandent d'office quand une page n'en déclare pas (page d'un devis dont l'entreprise n'a pas
 * de logo) : jamais la page introuvable de l'outil, une réponse vide. L'icône de l'équipe est /apple-icon.png.
 */
export const ICONE_D_OFFICE = /^\/(favicon\.ico|apple-touch-icon(-\d+x\d+)?(-precomposed)?\.png)$/;

export type CheminDevis =
  | { type: "hors-devis" }
  | { type: "equipe" }
  | { type: "page-devis"; jeton: string }
  | { type: "fichier-devis"; jeton: string }
  | { type: "lien-introuvable" };

export function cheminDevis(pathname: string): CheminDevis {
  if (!/^\/devis/i.test(pathname)) return { type: "hors-devis" };
  if (PAGES_EQUIPE.has(pathname)) return { type: "equipe" };
  // Écrit exactement (minuscules) : /devis/accepter/<jeton> et ses fichiers ; tout le reste est une adresse mal recopiée.
  const morceaux = pathname.split("/");
  if (morceaux[1] === "devis" && morceaux[2] === "accepter" && TOKEN_RE.test(morceaux[3] ?? "")) {
    if (morceaux.length === 4) return { type: "page-devis", jeton: morceaux[3] };
    if (morceaux.length === 5 && FICHIERS.has(morceaux[4])) return { type: "fichier-devis", jeton: morceaux[3] };
  }
  return { type: "lien-introuvable" };
}

/**
 * Adresse de vérification d'une adresse des devis (route src/app/verification-adresse-devis/route.ts) : le serveur l'appelle
 * sur le domaine saisi pour une entreprise et attend une réponse signée par l'application. Ouverte sur un hôte client, sans
 * session ni lecture de la base.
 */
export const CHEMIN_VERIFICATION = "/verification-adresse-devis";

/** Réponse de /robots.txt sur un hôte client : rien à indexer. */
export const ROBOTS_CLIENT = "User-agent: *\nDisallow: /\n";
