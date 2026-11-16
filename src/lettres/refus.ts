// Les refus d'envoi que l'écran de la lettre reconnaît pour proposer la suite (lot 4, étape 5), module pur.

/** L'adresse refusée par le serveur d'envoi (ADRESSE_REFUSEE de src/mail/send.ts) : « Modifier » et « Par la poste ». */
export function estAdresseRefusee(erreur: string | null | undefined): boolean {
  return typeof erreur === "string" && /l'adresse a été refusée/.test(erreur);
}
