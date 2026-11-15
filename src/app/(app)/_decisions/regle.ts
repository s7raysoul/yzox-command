import { entreprisesCochees } from "@/chantiers/aujourdhui";
import type { LigneChantier } from "@/chantiers/rail";

// La règle d'une décision (module pur) : pour qui vaut un « Garder », un « Écarter » ou un « Plus tard », et ce que l'écran en
// dit, côté écran : les gestes d'Aujourd'hui, de la liste des chantiers et de la page d'un chantier passent tous par le module
// des décisions (decisions.tsx), qui lit ceci. Ce n'est pas le seul endroit où « une décision vaut pour tout le chantier » est
// écrit : la base (project_triage, decide_liasse), discardProject et snoozeProject, l'ancien Tri et les textes de
// src/triage/liasses.ts le supposent aussi (à reprendre avec le lot 11).
//
// Règle actuelle : une décision vaut pour tout le chantier, donc pour toutes les entreprises que la base coche d'office
// (entreprisesChantier.cochee), même quand une entreprise est choisie en haut ; l'écran le dit (avisPortee).
//
// Quand la décision se fera par entreprise (« garder pour elle seule », décision du patron, en préparation côté base) :
// - PORTEE passe à "entreprise" ;
// - entreprisesDuGeste ne rend plus que l'entreprise choisie (si la base la coche), et toutes les cochées en « Toutes » ;
// - avisPortee dit « Pour Menuiserie seulement : le chantier reste à trier pour les autres. » ;
// - les actions serveur (garderChantier, et discardProject / snoozeProject appelées par decisions.tsx) reçoivent l'entreprise ;
// - les lignes d'une décision prise n'affichent plus « Menuiserie + 4 autres » mais le seul nom choisi (nomsLigne).

export type Portee = "chantier" | "entreprise";

/** Pour qui vaut une décision aujourd'hui. */
export const PORTEE: Portee = "chantier";

/**
 * Les entreprises qu'un « Garder » d'un appui retient : celles que la base coche d'office, parmi les entreprises connues de
 * l'écran (actives). entrepriseChoisie : l'identifiant choisi en haut (sans effet tant que PORTEE vaut "chantier").
 */
export function entreprisesDuGeste(
  ligne: Pick<LigneChantier, "entreprisesChantier">,
  connues: ReadonlySet<string>,
  entrepriseChoisie: string | null,
  portee: Portee = PORTEE,
): string[] {
  const cochees = entreprisesCochees(ligne).filter((id) => connues.has(id));
  if (portee === "entreprise" && entrepriseChoisie) return cochees.filter((id) => id === entrepriseChoisie);
  return cochees;
}

/**
 * Ce que l'écran dit de la portée d'une décision, sous un panneau qui décide (« Écarter ? », « Revoir quand ? ») : rien en
 * « Toutes » ; avec une entreprise choisie, que la décision vaut pour tout le groupe. Commence par une espace (suite de phrase).
 */
export function avisPortee(nomEntrepriseChoisie: string | null, portee: Portee = PORTEE): string {
  if (!nomEntrepriseChoisie) return "";
  return portee === "entreprise"
    ? ` Pour ${nomEntrepriseChoisie} seulement : le chantier reste à trier pour les autres.`
    : " La décision vaut pour toutes les entreprises du groupe.";
}
