// Les phrases de la page de connexion après une session refusée (requireUser, src/lib/auth.ts).

/** La session refusée par le serveur de connexion (compte supprimé, session révoquée ou expirée). */
export const SESSION_EXPIREE = "Votre session a expiré : reconnectez-vous.";

/** Le serveur de connexion n'a pas répondu : la session n'est pas fermée, réessayer suffit souvent. */
export const SERVEUR_MUET = "La connexion n'a pas pu être vérifiée pour l'instant : réessayez, ou reconnectez-vous.";
