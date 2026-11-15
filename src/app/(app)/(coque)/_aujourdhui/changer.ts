// « Garder », « Changer » et « Annuler » sur une ligne de l'écran Aujourd'hui (module pur, sans React ni serveur).
//
// Chaque ligne gardée tient la pile de toutes ses annulations depuis le « Garder » d'origine, chacune avec les entreprises de la
// décision qu'elle défait. « Annuler » les rejoue toutes, de la dernière à la première, jusqu'à « à trier » : après deux
// « Changer » d'un appel d'offres, la pile a trois pas (changement 2, changement 1, garder). Une annulation qui échoue en
// chemin laisse le chantier dans l'état du pas qui n'a pas pu être défait, et on le dit.

export type Pas<U> = { undo: U; entreprises: string[] };

/**
 * Comment « Changer » écrit, au moment de confirmer, à partir de ce qui a été figé à l'ouverture du panneau :
 * - deja_range : la décision en place n'est plus connue (rien à changer sans risque : on le dit, on relit la page) ;
 * - un_temps : appel d'offres, une seule écriture (keepProject réécrit la décision ; pas de message commun) ;
 * - deux_temps : mise à l'enquête, défaire toute la pile puis garder pour les nouvelles entreprises (le message commun et sa
 *   rédaction ne peuvent pas changer d'entreprises en place).
 */
export function planChangement(pile: readonly Pas<unknown>[] | null | undefined, sorte: string): "deja_range" | "un_temps" | "deux_temps" {
  if (!pile || pile.length === 0) return "deja_range";
  return sorte === "appel_offres" ? "un_temps" : "deux_temps";
}

/** La pile après un changement réussi. */
export function pileApresChangement<U>(pile: readonly Pas<U>[], plan: "un_temps" | "deux_temps", undo: U, entreprises: string[]): Pas<U>[] {
  return plan === "un_temps" ? [...pile, { undo, entreprises }] : [{ undo, entreprises }];
}

/**
 * Où en est le chantier quand « Changer » échoue : la décision d'avant tient (un temps, ou deux temps dont la première écriture
 * a échoué), ou le chantier est de nouveau à trier (deux temps : la décision d'avant a été défaite, la nouvelle n'a pas pu
 * s'écrire).
 */
export function etatApresEchec(plan: "un_temps" | "deux_temps", avantDefaite: boolean): "avant" | "a_trier" {
  return plan === "deux_temps" && avantDefaite ? "a_trier" : "avant";
}

export type ResultatAnnulation<U> =
  | { etat: "a_trier" }
  /** Rien n'a pu être défait : la décision en place tient. */
  | { etat: "intact"; erreur: string }
  /** Défait en partie : le chantier reste gardé pour les entreprises du dernier pas de reste. */
  | { etat: "garde"; reste: Pas<U>[]; erreur: string };

/** Rejoue toutes les annulations de la pile, de la dernière à la première. defaire : l'action serveur (undoDecision). */
export async function annulerPile<U>(
  pile: readonly Pas<U>[],
  defaire: (undo: U) => Promise<{ error?: string } | void | undefined>,
): Promise<ResultatAnnulation<U>> {
  for (let i = pile.length - 1; i >= 0; i--) {
    let erreur: string | null = null;
    try {
      const r = await defaire(pile[i].undo);
      if (r && r.error) erreur = r.error;
    } catch {
      erreur = "Vérifiez la connexion et réessayez.";
    }
    if (erreur) return i === pile.length - 1 ? { etat: "intact", erreur } : { etat: "garde", reste: pile.slice(0, i + 1), erreur };
  }
  return { etat: "a_trier" };
}
