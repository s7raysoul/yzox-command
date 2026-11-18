// « Garder », « Changer » et « Annuler » sur une ligne de l'écran Aujourd'hui (module pur, sans React ni serveur).
//
// Chaque ligne gardée tient la pile de toutes ses annulations depuis le « Garder » d'origine, chacune avec les entreprises de la
// décision qu'elle défait. « Annuler » les rejoue toutes, de la dernière à la première, jusqu'à « à trier » : après deux
// « Changer » d'un appel d'offres, la pile a trois pas (changement 2, changement 1, garder). Une annulation qui échoue en
// chemin laisse le chantier dans l'état du pas qui n'a pas pu être défait, et on le dit.

import { finDesLettresRestees, type LettresRestees } from "@/triage/lettres";

export type Pas<U> = { undo: U; entreprises: string[] };

/**
 * Comment « Changer » écrit, au moment de confirmer, à partir de ce qui a été figé à l'ouverture du panneau :
 * - deja_range : la décision en place n'est plus connue (rien à changer sans risque : on le dit, on relit la page) ;
 * - deux_temps : défaire toute la pile (chaque geste par son identifiant, lettres créées comprises) puis garder pour les
 *   nouvelles entreprises. Depuis la décision par entreprise (lot 11), un « Garder » n'écrit que pour les entreprises qu'il
 *   nomme : réécrire d'un seul temps laisserait gardée une entreprise décochée. Vrai aussi pour un appel d'offres (sorte).
 * un_temps reste connu de pileApresChangement et etatApresEchec, mais n'est plus proposé.
 */
export function planChangement(pile: readonly Pas<unknown>[] | null | undefined, sorte: string): "deja_range" | "un_temps" | "deux_temps" {
  void sorte;
  if (!pile || pile.length === 0) return "deja_range";
  return "deux_temps";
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

/**
 * Les entreprises dont les lettres sont à défaire quand « Changer » échoue : la décision d'avant a été défaite en gardant les
 * lettres des entreprises restées cochées (deux temps), et le nouveau « Garder » n'a pas tenu. Sinon rien (la décision d'avant
 * tient, ses lettres avec elle).
 */
export function lettresANettoyer(plan: "un_temps" | "deux_temps", avantDefaite: boolean, gardeesPourChanger: readonly string[]): string[] {
  return plan === "deux_temps" && avantDefaite ? [...gardeesPourChanger] : [];
}

/** La phrase du serveur quand une entreprise a décidé autrement depuis le geste annulé (undoDecision) : l'écran la relaie. */
export const AUTRE_DECISION_RESTE = "Décision annulée ; une entreprise avait décidé autrement depuis : sa décision reste.";

/** Ce qu'une annulation rend, en plus d'un refus : une décision d'une autre entreprise qui reste, des lettres qui restent. */
export type SuiteDeLAnnulation = { autreDecision?: boolean; lettresRestees?: LettresRestees };

export type ResultatAnnulation<U> =
  | ({ etat: "a_trier" } & SuiteDeLAnnulation)
  /** Rien n'a pu être défait : la décision en place tient. */
  | { etat: "intact"; erreur: string }
  /** Défait en partie : le chantier reste gardé pour les entreprises du dernier pas de reste. */
  | { etat: "garde"; reste: Pas<U>[]; erreur: string };

/** Rejoue toutes les annulations de la pile, de la dernière à la première. defaire : l'action serveur (undoDecision). */
export async function annulerPile<U>(
  pile: readonly Pas<U>[],
  defaire: (undo: U) => Promise<({ error?: string } & SuiteDeLAnnulation) | void | undefined>,
): Promise<ResultatAnnulation<U>> {
  // Ce que chaque pas rend (une entreprise décidée autrement, des lettres qui restent) : réuni pour le message de la fin.
  let autreDecision = false;
  const corrigees = new Set<string>();
  const parties = new Set<string>();
  for (let i = pile.length - 1; i >= 0; i--) {
    let erreur: string | null = null;
    try {
      const r = await defaire(pile[i].undo);
      if (r && r.error) erreur = r.error;
      else if (r) {
        if (r.autreDecision) autreDecision = true;
        for (const id of r.lettresRestees?.corrigees ?? []) corrigees.add(id);
        for (const id of r.lettresRestees?.parties ?? []) parties.add(id);
      }
    } catch {
      erreur = "Vérifiez la connexion et réessayez.";
    }
    if (erreur) return i === pile.length - 1 ? { etat: "intact", erreur } : { etat: "garde", reste: pile.slice(0, i + 1), erreur };
  }
  // Une lettre partie depuis sa correction ne se dit qu'une fois : partie.
  for (const id of parties) corrigees.delete(id);
  return { etat: "a_trier", autreDecision, lettresRestees: { corrigees: [...corrigees], parties: [...parties] } };
}

/**
 * Le message après « Annuler » rejoué jusqu'au bout (module pur) : « Borex est de nouveau à trier. », avec les lettres qui
 * restent (« ; la lettre que vous avez corrigée reste sur sa page. », « ; la lettre déjà partie reste. ») ; une entreprise
 * décidée autrement depuis : la phrase du serveur (AUTRE_DECISION_RESTE), le chantier n'est pas tout à fait à trier.
 */
export function messageApresAnnulation(nom: string, r: SuiteDeLAnnulation): string {
  const fin = finDesLettresRestees(r.lettresRestees);
  if (r.autreDecision) return `${AUTRE_DECISION_RESTE.slice(0, -1)}${fin}`;
  return `${nom} est de nouveau à trier${fin}`;
}
