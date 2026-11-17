import { TRI_BATCH } from "./config";

// Le compteur du Tri (module pur), seul reste des liasses de l'ancien Tri (lot 8, ménage : la feuille des liasses, leurs textes
// et leur groupement sont partis avec la page /tri). La base compte encore les chantiers « en liasse » (day_counts) ; l'alerte
// du matin et l'accueil les disent « groupes à mettre de côté ».

/**
 * Compteur du Tri (pastille, badge de l'onglet, alerte, accueil) : liasses à viser non vides, plus les cartes restantes du
 * lot de 20. Un visa compte pour une décision, une carte pour une ; les installateurs sont dans la pile.
 */
export function triageAViser(
  c: { triage_due: number; triage_en_liasse: number; triage_liasses: number; triage_decided_cards_today: number },
  batch: number = TRI_BATCH,
): { liasses: number; pile: number; target: number; done: number; cartes: number; total: number } {
  const pile = Math.max(0, c.triage_due - c.triage_en_liasse);
  const target = Math.min(batch, c.triage_decided_cards_today + pile);
  const done = Math.min(c.triage_decided_cards_today, target);
  const cartes = target - done;
  return { liasses: c.triage_liasses, pile, target, done, cartes, total: c.triage_liasses + cartes };
}
