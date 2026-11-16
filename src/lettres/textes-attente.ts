// Ce que l'écran dit des lettres que la carte ne touche pas (étape 10, N1) : module pur, pour les composants client.

/** « 3 lettres plus anciennes seront réécrites quand vous garderez leur chantier. » ; null : aucune. */
export function texteLettresEnAttente(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? "1 lettre plus ancienne sera réécrite quand vous garderez son chantier."
    : `${n} lettres plus anciennes seront réécrites quand vous garderez leur chantier.`;
}

/** La phrase pour toutes les lettres « à réécrire au Garder » d'une carte (sauf celle qu'on exclut, ouverte à l'écran). */
export function phraseAttenteDeLaCarte(enAttente: Readonly<Record<string, { raison: string }>> | undefined, sauf?: string): string | null {
  const n = Object.entries(enAttente ?? {}).filter(([id, a]) => id !== sauf && a.raison === "a_reecrire_au_garder").length;
  return texteLettresEnAttente(n);
}
