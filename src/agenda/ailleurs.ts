import { filtrerEvenements, type EcheanceFiltrable } from "@/companies/choix";
import { autreMetier } from "./lots";

// « Ailleurs » des échéances, une seule règle pour « Cette semaine » de l'accueil et pour l'Agenda (module pur) : il compte ce
// que « Toutes les entreprises » montre en ligne et que l'écran filtré ne montre pas. Un délai d'offre replié en « autre
// métier » dans « Toutes » n'y est jamais compté : il n'y était pas une ligne non plus.

/**
 * « Cette semaine » : ses lignes (échéances de l'entreprise, sans les délais d'offre d'un autre métier pour elle), le nombre
 * de délais d'un autre métier dits à part, et les échéances d'ailleurs, dans l'ordre reçu. Un délai gardé pour l'entreprise
 * mais replié pour elle, alors qu'il est une ligne dans « Toutes » (le lot d'une autre entreprise concernée), n'est pas une
 * ligne : il est compté dans « Ailleurs », « aujourd'hui » compris, et retiré des délais d'un autre métier pour n'être dit
 * qu'une fois. entreprise null : les lignes et le nombre de v3.4, rien ailleurs.
 */
export function echeancesSemaine<T extends EcheanceFiltrable>(
  events: readonly T[],
  entreprise: { id: string; cfcCodes: readonly string[] } | null,
): { lignes: T[]; autreMetier: number; ailleurs: T[] } {
  const gardees = filtrerEvenements(events, entreprise);
  const lignes = gardees.filter((event) => !autreMetier(event));
  const enLigne = new Set(lignes.map((event) => event.uid));
  const ailleurs = entreprise ? events.filter((event) => !autreMetier(event) && !enLigne.has(event.uid)) : [];
  const comptees = new Set(ailleurs.map((event) => event.uid));
  return { lignes, autreMetier: gardees.filter((event) => autreMetier(event) && !comptees.has(event.uid)).length, ailleurs };
}

/**
 * Agenda : échéances d'ailleurs, dans l'ordre reçu. Une échéance gardée pour l'entreprise y reste visible, même repliée à son
 * jour en « autre métier » : elle n'est pas comptée ; un délai replié dans « Toutes » ne l'est jamais. [] sans entreprise.
 */
export function ailleursAgenda<T extends EcheanceFiltrable>(
  events: readonly T[],
  entreprise: { id: string; cfcCodes: readonly string[] } | null,
): T[] {
  if (!entreprise) return [];
  const gardees = new Set(filtrerEvenements(events, entreprise).map((event) => event.uid));
  return events.filter((event) => !autreMetier(event) && !gardees.has(event.uid));
}
