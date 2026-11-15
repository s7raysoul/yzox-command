// Adresses du client sous /devis (module pur, lu par src/proxy.ts et ses tests). Un client qui recopie mal le lien de son
// devis ne doit jamais voir l'outil (ni la connexion de l'équipe, ni sa page introuvable) : toute adresse qui commence par
// « /devis », quelle que soit la casse, et qui n'est ni un lien de devis ni une page de l'équipe, va à la page neutre
// « Ce lien n'est plus valable » (src/app/devis/not-found.tsx), en 404. Cette page ne lit rien : elle ne révèle rien.

/**
 * En-tête de requête posé par le proxy sur toute adresse sous /devis (et retiré de toute autre requête, même envoyé par le
 * navigateur) : la page introuvable générale (src/app/not-found.tsx), que Next glisse aussi, invisible, dans les données de
 * chaque page, rend alors la page neutre du client au lieu de celle de l'outil. Rien d'Erigo dans le code d'une page du client.
 */
export const ENTETE_ESPACE_CLIENT = "x-espace-client";

/** Adresse interne de la page neutre (servie par src/app/devis/[[...reste]], qui répond 404). */
export const LIEN_INTROUVABLE = "/devis/lien-introuvable";

/** Pages de l'équipe sous /devis (groupe (app)) : elles restent derrière la connexion. */
const PAGES_EQUIPE = new Set(["/devis/nouveau"]);

export type CheminDevis = "hors-devis" | "lien-client" | "equipe" | "lien-introuvable";

export function cheminDevis(pathname: string): CheminDevis {
  if (!/^\/devis/i.test(pathname)) return "hors-devis";
  // Écrit exactement (minuscules) : le lien du client et ses fichiers (PDF, icône), chacun vérifie lui-même le jeton ; un
  // morceau en trop tombe sur la page neutre de src/app/devis/[[...reste]].
  if (pathname.startsWith("/devis/accepter/")) return "lien-client";
  if (PAGES_EQUIPE.has(pathname)) return "equipe";
  return "lien-introuvable";
}
