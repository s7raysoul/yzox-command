import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { ChoixEntreprises } from "@/chantiers/lecture";
import { lireNombreDuTour, lireTourDuJour, TOUR_LIMITE_DEFAUT, TOUR_LIMITE_MAX } from "@/chantiers/lecture-tour";
import { decisionsDuTour, type DecisionDuTour } from "@/chantiers/tour";

// Le tour du jour (lot 6) : une seule source, la base (tour_du_jour, migration 20261117350000) : la règle (encore à décider,
// celle de Nouveau), la fenêtre (7 jours) et l'ordre (l'échéance, puis la note) sont les siens. Le bouton de l'accueil lit son
// total (lireNombreDuTour), l'écran ses lignes (lireTourDuJour) : le même nombre, toujours.

type Client = SupabaseClient<Database>;

export type TourDuJour = {
  jour: string;
  /** Toutes les décisions pressées (le nombre de la base, sans plafond). */
  total: number;
  /** Les douze premières, dans l'ordre de la base. */
  decisions: DecisionDuTour[];
  /** Les clés encore à décider selon la base (jusqu'à cent) : une décision prise ailleurs entre-temps se saute. */
  encore: string[];
};

/** L'écran du tour : une lecture (cent lignes au plus) ; les douze premières font le tour, toutes disent ce qui reste. */
export async function lireLeTour(client: Client, entreprises: ChoixEntreprises): Promise<TourDuJour> {
  const lu = await lireTourDuJour(client, { entreprises, limite: TOUR_LIMITE_MAX });
  return { jour: lu.jour, total: lu.total, decisions: decisionsDuTour(lu.lignes.slice(0, TOUR_LIMITE_DEFAUT)), encore: lu.lignes.map((l) => l.cle) };
}

/** Le nombre du bouton de l'accueil : celui que l'écran du tour montrera (douze au plus) ; null : lecture manquée. */
export async function nombreDuTour(client: Client, entreprises: ChoixEntreprises): Promise<number | null> {
  try {
    return Math.min(await lireNombreDuTour(client, entreprises), TOUR_LIMITE_DEFAUT);
  } catch (error) {
    console.error("Aujourd'hui : nombre du tour", error);
    return null;
  }
}
