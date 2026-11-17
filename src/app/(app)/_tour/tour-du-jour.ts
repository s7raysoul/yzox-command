import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { ChoixEntreprises } from "@/chantiers/lecture";
import { lireNombreDuTour, lireTourDuJour, TOUR_LIMITE_DEFAUT, TOUR_LIMITE_MAX, type LigneDuTour } from "@/chantiers/lecture-tour";
import type { MalNotes } from "@/chantiers/tour";

// Le tour du jour (lot 6) : une seule source, la base (tour_du_jour, migration 20261117350000) : la règle (encore à décider,
// celle de Nouveau), la fenêtre (7 jours) et l'ordre (l'échéance, puis la note) sont les siens. Le bouton de l'accueil lit son
// total (lireNombreDuTour), l'écran ses lignes (lireTourDuJour) : le même nombre, toujours.

type Client = SupabaseClient<Database>;

export type TourDuJour = {
  jour: string;
  /** Toutes les décisions pressées encore à décider (le nombre de la base, sans plafond). */
  total: number;
  /** Les clés encore à décider selon la base (jusqu'à cent) : une décision prise ailleurs entre-temps se saute. */
  encore: string[];
  /**
   * Les lignes de la base, dans son ordre (les quarante-huit premières) : le tour s'y compose (sans les passées du jour), et la
   * carte affichée prend sa ligne relue après chaque geste (décisions à jour).
   */
  lignes: LigneDuTour[];
  /**
   * La carte groupée des chantiers pressés notés 2 ou moins (décision du patron, 17.11.2026) : rendue par la base avec la
   * migration 20261117470000 (à venir) ; null tant qu'elle ne l'est pas (aucune carte groupée, rien d'inventé).
   */
  malNotes: MalNotes | null;
};

/** Les lignes passées à l'écran : de quoi composer quatre tours de douze sans relire. */
export const LIGNES_DU_TOUR = 4 * TOUR_LIMITE_DEFAUT;

/** L'écran du tour : une lecture (cent lignes au plus) ; les quarante-huit premières vont à l'écran, toutes disent ce qui reste. */
export async function lireLeTour(client: Client, entreprises: ChoixEntreprises): Promise<TourDuJour> {
  const lu = await lireTourDuJour(client, { entreprises, limite: TOUR_LIMITE_MAX });
  return { jour: lu.jour, total: lu.total, encore: lu.lignes.map((l) => l.cle), lignes: lu.lignes.slice(0, LIGNES_DU_TOUR), malNotes: null };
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
