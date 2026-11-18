// Les durées des messages du kit (module pur, sans React) : lues par le message (src/kit/message.tsx) et par le serveur (la
// lettre d'un « Garder » attend que son « Annuler » ait disparu, src/jobs/run.ts). Une seule source : allonger un message
// allonge l'attente.

/** Un message sans action : 3,6 s (règle 5). */
export const DUREE_SANS_ACTION = 3600;
/** Un message avec une action reste au moins 10 s (règle 5)… */
export const ACTION_MIN = 10_000;
/** … et 30 s au plus, sauf durée plus longue donnée par l'écran. */
export const ACTION_MAX = 30_000;
/** Durée maximale d'une pause au survol ou au clavier (relecture 7, B7). */
export const PAUSE_MAX = 10_000;
