import { entreprisesCochees } from "@/chantiers/aujourdhui";
import type { LigneChantier } from "@/chantiers/rail";
import type { OptionsGeste } from "@/triage/gestes";
import { decisionPour, sansDecision } from "./decision-entreprise";

// La règle d'une décision (module pur) : pour qui vaut un « Garder », un « Écarter » ou un « Plus tard », et ce que l'écran en
// dit. Les gestes d'Aujourd'hui, de la liste des chantiers et de la page d'un chantier passent tous par le module des
// décisions (decisions.tsx), qui lit ceci ; la base décide entreprise par entreprise (tri_decider).
//
// Décision du patron (15.11.2026) : une décision vaut par entreprise.
// - Une entreprise choisie en haut de l'écran : le geste vaut pour elle seule ; le chantier reste à trier pour les autres.
// - « Toutes » : « Garder » vaut pour les entreprises cochées (celles que la base coche d'office, ou choisies dans
//   « Changer ») ; « Écarter » et « Plus tard » valent pour tout le groupe (toutes les entreprises actives qui n'ont pas
//   encore décidé : lot 13).

export type Portee = "chantier" | "entreprise";

/** Pour qui vaut une décision. */
export const PORTEE: Portee = "entreprise";

export type Geste = "garder" | "ecarter" | "plus_tard";

/**
 * Les entreprises d'un geste, parmi celles connues de l'écran (actives) :
 * - entreprise choisie : elle seule (pour « Garder », seulement si la base la coche : sinon on demande pour qui) ;
 * - « Toutes », « Garder » : les cochées d'office ;
 * - « Toutes », « Écarter » ou « Plus tard » : tout le groupe.
 */
export function entreprisesDuGeste(
  ligne: Pick<LigneChantier, "entreprisesChantier"> & Partial<Pick<LigneChantier, "decisions">>,
  connues: ReadonlySet<string>,
  entrepriseChoisie: string | null,
  geste: Geste = "garder",
  portee: Portee = PORTEE,
): string[] {
  const cochees = entreprisesCochees(ligne).filter((id) => connues.has(id));
  if (portee === "entreprise" && entrepriseChoisie) {
    if (geste !== "garder") return connues.has(entrepriseChoisie) ? [entrepriseChoisie] : [];
    return cochees.filter((id) => id === entrepriseChoisie);
  }
  // « Toutes » : une entreprise qui garde déjà ce chantier n'est pas gardée une seconde fois (son geste et sa lettre restent).
  if (geste === "garder") {
    const nouvelles = cochees.filter((id) => ligne.entreprisesChantier.find((e) => e.id === id)?.decision !== "garder");
    return nouvelles.length > 0 ? nouvelles : cochees;
  }
  if (portee !== "entreprise") return cochees;
  // Lot 13 : « Écarter » ou « Plus tard » en « Toutes » ne vaut que pour les entreprises qui n'ont pas encore décidé (un avis
  // reste dans Nouveau tant qu'une seule n'a pas décidé). Aucune : liste vide, pas de geste de tri sur cette ligne. Jamais de
  // geste qui remplace des décisions déjà prises (décision du patron, 16.11.2026).
  return sansDecision(ligne, [...connues]);
}

/** Il reste au moins une entreprise à décider sur cette ligne (entreprise choisie : la sienne ; « Toutes » : une des connues). */
export function resteADecider(
  ligne: Pick<LigneChantier, "entreprisesChantier"> & Partial<Pick<LigneChantier, "decisions">>,
  connues: ReadonlySet<string>,
  entrepriseChoisie: string | null,
): boolean {
  return entreprisesDuGeste(ligne, connues, entrepriseChoisie, "ecarter").length > 0;
}

/**
 * Pour qui vaut le geste, dit en tête d'un panneau qui décide (« Écarter ? », « Revoir quand ? ») : « Pour <nom complet de
 * l'entreprise> » avec une entreprise choisie, « Pour tout le groupe » en « Toutes ».
 */
export function pourQui(nomCompletChoisi: string | null): string {
  return nomCompletChoisi ? `Pour ${nomCompletChoisi}` : "Pour tout le groupe";
}

/**
 * Ce que l'écran ajoute sous un panneau qui décide : avec une entreprise choisie, que le chantier reste à trier pour les
 * autres ; rien en « Toutes » (le panneau dit déjà « Pour tout le groupe »). Commence par une espace (suite de phrase).
 */
export function avisPortee(nomEntrepriseChoisie: string | null, portee: Portee = PORTEE): string {
  if (!nomEntrepriseChoisie) return "";
  return portee === "entreprise"
    ? " Le chantier reste à trier pour les autres entreprises."
    : " La décision vaut pour toutes les entreprises du groupe.";
}

/**
 * La fin du message après un « Écarter » ou un « Plus tard » : « pour Chauffage », ou, pour toutes les entreprises, « pour vos
 * 5 entreprises » : le mot de la question du tour et du panneau (« Pour vos 5 entreprises ») ; sans le nombre, « pour tout le
 * groupe ».
 */
export function pourMessage(nomCourtChoisi: string | null, nombreEntreprises?: number): string {
  if (nomCourtChoisi) return `pour ${nomCourtChoisi}`;
  return nombreEntreprises && nombreEntreprises > 1 ? `pour vos ${nombreEntreprises} entreprises` : "pour tout le groupe";
}

/**
 * Le message d'un geste en « Toutes » écrit sans écraser (tri_decider, p_sans_ecraser) quand des entreprises avaient déjà
 * décidé entre l'affichage et l'écriture : « Gardé pour Plâtrerie ; Chauffage avait déjà décidé ». ecrites et laissees sont
 * des noms déjà assemblés (« Plâtrerie et Menuiserie ») ; null s'il n'y a rien de laissé (le message habituel vaut).
 */
export function texteLaissees(geste: "Gardé" | "Écarté" | "Plus tard", ecrites: string, laissees: string, plusieursLaissees: boolean): string | null {
  if (!laissees) return null;
  const avaient = `${laissees} ${plusieursLaissees ? "avaient" : "avait"} déjà décidé`;
  return ecrites ? `${geste} pour ${ecrites} ; ${avaient}` : `Rien n'a changé : ${avaient}`;
}

/**
 * Les options d'un geste (OptionsGeste) : « Toutes » → écrire sans écraser (la base laisse celles qui ont décidé entre-temps) ;
 * une entreprise choisie → sa vue, la décision que la ligne montrait pour elle (garder, ecarter, plus_tard, ou null si aucune
 * ou revenue) : la base refuse si elle a changé entre-temps. « Changer » passe { sansEcraser: false } lui-même.
 */
export function optionsDuGeste(
  ligne: Pick<LigneChantier, "entreprisesChantier"> & Partial<Pick<LigneChantier, "decisions">>,
  idEntrepriseChoisie: string | null,
  ids?: readonly string[],
): OptionsGeste {
  // La vue ne porte que sur une entreprise, la seule du geste : avec une entreprise choisie, un « Garder pour » qui en coche
  // d'autres part sans écraser (comme en « Toutes »), jamais avec une vue qui serait refusée.
  const seule = idEntrepriseChoisie !== null && (ids === undefined || (ids.length === 1 && ids[0] === idEntrepriseChoisie));
  if (!seule) return { sansEcraser: true };
  // decisionPour ignore un « plus tard » revenu : la vue dit alors null, comme pour une entreprise sans décision.
  return { sansEcraser: false, vue: { entreprise: idEntrepriseChoisie, decision: decisionPour(ligne, idEntrepriseChoisie)?.decision ?? null } };
}

/**
 * « Garder » d'un appui ou panneau « pour qui » ? Avec une entreprise choisie, ou sans notes : la règle d'avant (cochees du
 * module). Avec « Toutes » et des notes : le panneau, sauf dans le tour (lot 6, ergonome) quand la question a pu nommer des
 * entreprises (les cochées d'avance, notées 4 ou 5) : « Oui » garde directement pour elles, « Changer » dans le message.
 */
export function garderSansPanneau(o: { modeTour: boolean; idEntrepriseChoisie: string | null; aDesNotes: boolean; cochees: readonly string[] }): boolean {
  if (o.idEntrepriseChoisie || !o.aDesNotes) return o.cochees.length > 0;
  return o.modeTour && o.cochees.length > 0;
}
