// Les acheteurs du groupe (lot « prix-achat », dépôt) : les entreprises au nom desquelles les fournisseurs facturent. Une
// facture émise PAR l'une d'elles est une vente (à son propre client), jamais un prix d'achat : la lecture la classe « Pas une
// facture » d'achat (lecture-facture.ts, fabriquerEntree, garde-fou par le nom).
//
// La liste : les entreprises de l'application (table companies, lue à chaque lecture), plus celles du patron qui ne sont pas
// dans Erigo. Aucun réglage ne sait tenir une liste de noms sans migration (app_settings n'a pas de colonne pour cela) :
// elle vit ici, en constante, et se change par une petite modification du code. Aucun import (chargé par la tâche de fond).

/**
 * Entreprises du patron qui ne sont pas dans Erigo (réponse du patron, 26.11.2026 : APS Concept Sàrl est une autre entreprise
 * à lui). Elles comptent comme acheteurs, sans devenir des entreprises de l'application.
 */
export const ACHETEURS_HORS_APPLICATION: readonly string[] = ["APS Concept Sàrl"];

/** Tous les acheteurs : les entreprises de l'application, puis celles hors d'Erigo, sans doublon ni nom vide. */
export function acheteursDuGroupe(entreprises: readonly (string | null | undefined)[]): string[] {
  const vus = new Set<string>();
  const noms: string[] = [];
  for (const n of [...entreprises, ...ACHETEURS_HORS_APPLICATION]) {
    const nom = (n ?? "").replace(/\s+/g, " ").trim();
    if (!nom || vus.has(nom.toLowerCase())) continue;
    vus.add(nom.toLowerCase());
    noms.push(nom);
  }
  return noms;
}
