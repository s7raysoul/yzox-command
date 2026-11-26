// L'écran de l'offre ne garde de lettres_et_offres qu'une ligne : celle des « offres à préparer » de son chantier. Cette ligne
// n'existe que sous la condition de la base (lettres_et_offres, dernière définition : migration 20261118210000, famille
// « offres_a_preparer ») :
//
//   d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde
//   (d : la lettre de l'entreprise pour ce chantier, l'entreprise active : entreprises.c.is_active)
//
// Quand l'écran sait déjà, par ce qu'il a lu, que la ligne ne peut pas exister, il ne fait pas cette lecture lourde (elle passe
// par la file commune de la base). La règle d'ici est la même, ou plus prudente : dans le doute, on lit. « garde » (le tri de
// l'entreprise) et le droit de lire ne sont pas connus ici : ils ne retirent jamais la lecture.

/** Le délai de remise est comparé à l'heure de la base (now()), pas à celle du serveur : cet écart d'horloge est toléré. */
export const MARGE_HORLOGE_MS = 5 * 60_000;

export type OffrePourLaLigne = { kind: string; status: string; depose_le: string | null };

/**
 * Faut-il lire lettres_et_offres pour trouver la ligne « offres à préparer » de cette offre ? Non seulement quand la base ne
 * peut pas la rendre : pas de lettre, une lettre qui n'est pas une offre, une offre écartée (« ignore ») ou déposée, un délai
 * de remise inconnu ou passé (de plus que la marge d'horloge), une entreprise désactivée. Le délai est un instant (timestamptz
 * comparé à now()), pas un jour de Zurich : le jour de la remise, la ligne existe jusqu'à l'heure de la remise.
 */
export function ligneAPreparerPossible(
  draft: OffrePourLaLigne | null,
  remise: string | null,
  entrepriseActive: boolean,
  maintenant: Date = new Date(),
): boolean {
  if (!draft || !entrepriseActive) return false;
  if (draft.kind !== "offre" || draft.status === "ignore" || draft.depose_le != null) return false;
  if (!remise) return false;
  const fin = Date.parse(remise);
  // Une date illisible : on lit (la base sait la comparer, l'écran non).
  if (Number.isNaN(fin)) return true;
  return fin > maintenant.getTime() - MARGE_HORLOGE_MS;
}
