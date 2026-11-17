// La relance d'un devis retirée par un refus « après coup » (relancePlusAValider : écartée, partie, signée ailleurs) pendant
// que son panneau était ouvert. La page relue remonte l'écran du devis (sa clé suit la relance et la signature, cle.ts) : le
// panneau ouvert et la phrase du refus étaient perdus, l'écran se refermait sans rien dire (vu au navigateur, 390 px). Le refus
// est confié ici le temps de la relecture ; l'écran remonté rouvre « La relance n'a plus lieu d'être » et dit pourquoi.
// En mémoire de l'onglet seulement (rien n'est écrit nulle part), et pour peu de temps.

/** Au-delà, un refus gardé ne rouvre plus rien (la relecture est arrivée depuis longtemps). */
export const DUREE_DU_RETRAIT_MS = 30_000;

const gardes = new Map<string, { refus: string; at: number }>();

/** Le refus après coup d'un geste sur la relance de ce devis, gardé pour l'écran que la page relue va remonter. */
export function garderLeRetrait(quoteId: string, refus: string, maintenant = Date.now()) {
  gardes.set(quoteId, { refus, at: maintenant });
}

/** Le refus gardé pour ce devis, s'il est récent ; sinon null. */
export function retraitGarde(quoteId: string, maintenant = Date.now()): string | null {
  const g = gardes.get(quoteId);
  if (!g || maintenant - g.at > DUREE_DU_RETRAIT_MS) return null;
  return g.refus;
}

/** Lu par l'écran remonté : il ne se rouvre pas une seconde fois. */
export function oublierLeRetrait(quoteId: string) {
  gardes.delete(quoteId);
}
