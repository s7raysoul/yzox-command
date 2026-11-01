// Règles de l'espace client du devis partagées par la page publique (navigateur) et le serveur. Module sans dépendance serveur.

/** Texte exact de la case d'accord : affiché au client et conservé tel quel dans la preuve d'acceptation. */
export const ACCEPT_CONSENT = "J'accepte ce devis et ses conditions";

export const ACCEPTED_NAME_MIN = 2;
export const ACCEPTED_NAME_MAX = 120;

/** Image de la signature : PNG de 200 Ko au plus. */
export const SIGNATURE_MAX_BYTES = 200 * 1024;

/** Question du client et précisions d'une demande de nouvelle version. */
export const MESSAGE_MAX = 2000;
export const PHONE_MAX = 40;

/** Au plus 5 messages par devis et par heure (garde-fou de la base). */
export const MESSAGES_PER_HOUR = 5;
