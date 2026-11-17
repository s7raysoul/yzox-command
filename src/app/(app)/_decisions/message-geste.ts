// La durée du message d'un geste (module pur). Partout : la règle du kit (avec « Annuler » : au moins 10 s, puis le premier appui
// ailleurs, 30 s au plus ; src/kit/message.tsx, règle 5).
// Dans le tour (« Faire le tour ») : un message qui porte « Annuler » reste jusqu'au geste suivant (la décision suivante le
// remplace, « Passer » le remplace par le sien, « Quitter » change de page) ; vu au navigateur le 17.11.2026, 8 s ne suffisaient
// pas pendant qu'on lit la carte suivante.

/**
 * Jusqu'au geste suivant, mais dix minutes au plus : « Annuler » d'un « Garder » défait aussi les lettres rédigées depuis, et
 * ce nettoyage (defaireLettresGardees) ne remonte que deux heures en arrière ; bien en deçà, la décision est tenue pour prise.
 */
export const JUSQU_AU_GESTE_SUIVANT = 10 * 60_000;

type OptionsMessage = { annuler?: unknown; duree?: number; partAuToucher?: boolean };

/** Les options d'un message du module des décisions : tenues jusqu'au geste suivant quand l'écran le demande. */
export function optionsDuMessage<T extends OptionsMessage>(options: T | undefined, jusquAuGesteSuivant: boolean): T | undefined {
  if (!jusquAuGesteSuivant || !options?.annuler) return options;
  // Ni la durée ni un appui ailleurs (ouvrir un panneau de la carte suivante) ne le font partir : seul le geste suivant.
  return { ...options, duree: JUSQU_AU_GESTE_SUIVANT, partAuToucher: false };
}

/** Le message de « Passer » dans le tour : il remplace celui du geste d'avant (et son « Annuler »). */
export function textePasse(lieu: string): string {
  return `${lieu} passé : il reviendra au tour de demain.`;
}
