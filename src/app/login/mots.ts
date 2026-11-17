import { isAuthRetryableFetchError } from "@supabase/supabase-js";

// Les phrases de la page de connexion : après une session refusée (requireUser, src/lib/auth.ts), et quand la connexion échoue.

/** La session refusée par le serveur de connexion (compte supprimé, session révoquée ou expirée). */
export const SESSION_EXPIREE = "Votre session a expiré : reconnectez-vous.";

/** Le serveur de connexion n'a pas répondu : la session n'est pas fermée, réessayer suffit souvent. */
export const SERVEUR_MUET = "La connexion n'a pas pu être vérifiée pour l'instant : réessayez, ou reconnectez-vous.";

/** Connexion refusée : e-mail ou mot de passe faux, compte inconnu (jamais dit à part : on ne révèle pas si le compte existe). */
export const IDENTIFIANTS_INCORRECTS = "E-mail ou mot de passe incorrect.";

/** Le serveur de connexion ne répond pas (réseau coupé, panne 5xx) : rien n'est dit du compte. */
export const SERVEUR_SANS_REPONSE = "Le serveur de connexion ne répond pas : réessayez.";

/** Trop d'essais de connexion en peu de temps (erreur 429) : rien n'est dit du compte, il suffit d'attendre. */
export const TROP_DE_TENTATIVES = "Trop de tentatives de connexion : attendez quelques minutes, puis réessayez.";

/**
 * Le message d'une connexion qui échoue : une panne passagère du serveur de connexion (isAuthRetryableFetchError de
 * supabase-js : pas de réponse, ou une erreur 5xx) n'est pas un mauvais mot de passe, une limite de tentatives atteinte
 * (429) non plus ; toute autre erreur garde le message d'avant.
 */
export function messageDeConnexionRefusee(error: unknown): string {
  if (isAuthRetryableFetchError(error)) return SERVEUR_SANS_REPONSE;
  if (typeof error === "object" && error !== null && (error as { status?: unknown }).status === 429) return TROP_DE_TENTATIVES;
  return IDENTIFIANTS_INCORRECTS;
}
