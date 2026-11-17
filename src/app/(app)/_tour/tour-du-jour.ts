import { choisirLeTour, type DecisionDuTour } from "@/chantiers/tour";
import type { LigneChantier } from "@/chantiers/rail";
import { resteADecider } from "../_decisions/regle";

// Le tour du jour, une seule fonction pour le bouton de l'accueil et l'écran du tour (lot 6) : les mêmes lignes (lireAujourdhui,
// TOUR_LECTURE), la même règle des ✕ ✓ (resteADecider, pour l'entreprise de l'appareil ou toutes), le même choix
// (choisirLeTour). Le nombre du bouton est toujours celui du tour.

export function tourDuJour(
  lignes: readonly LigneChantier[],
  o: { jour: string; actives: readonly string[]; choisie: string | null; max?: number },
): DecisionDuTour[] {
  const connues = new Set(o.actives);
  return choisirLeTour(lignes, { jour: o.jour, decidable: (l) => resteADecider(l, connues, o.choisie), max: o.max });
}
