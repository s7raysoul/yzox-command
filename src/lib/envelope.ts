// Enveloppe à fenêtre partagée par les lettres et le PDF du devis : l'adresse du destinataire doit tomber dans la fenêtre.

/** Fenêtre d'une enveloppe C5/6 à fenêtre à droite, en mm depuis le bord gauche et le haut de la feuille. */
export const ADDRESS_WINDOW = { left: 118, top: 52, width: 85, height: 35 } as const;

/** Millimètres en points PDF (72 points par pouce). */
export function mm(value: number) {
  return (value * 72) / 25.4;
}
