// La durée du message d'un geste (module pur). Partout : celle du kit (8 s avec « Annuler », 3,6 s sinon ; src/kit/message.tsx).
// Dans le tour (« Faire le tour ») : un message qui porte « Annuler » reste jusqu'au geste suivant (la décision suivante le
// remplace, « Passer » le remplace par le sien, « Quitter » change de page) ; vu au navigateur le 17.11.2026, 8 s ne suffisaient
// pas pendant qu'on lit la carte suivante.

/** Le plus long minuteur du navigateur (2^31 − 1 ms) : le message ne part pas seul. */
export const JUSQU_AU_GESTE_SUIVANT = 2 ** 31 - 1;

type OptionsMessage = { annuler?: unknown; duree?: number };

/** Les options d'un message du module des décisions : tenues jusqu'au geste suivant quand l'écran le demande. */
export function optionsDuMessage<T extends OptionsMessage>(options: T | undefined, jusquAuGesteSuivant: boolean): T | undefined {
  if (!jusquAuGesteSuivant || !options?.annuler) return options;
  return { ...options, duree: JUSQU_AU_GESTE_SUIVANT };
}

/** Le message de « Passer » dans le tour : il remplace celui du geste d'avant (et son « Annuler »). */
export function textePasse(lieu: string): string {
  return `${lieu} passé : il reviendra au prochain tour.`;
}
