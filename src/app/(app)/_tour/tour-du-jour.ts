import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { ChoixEntreprises } from "@/chantiers/lecture";
import {
  annulerLesEcarts,
  lireNombresDuTour,
  lireTourDuJour,
  TOUR_JOURS_DEFAUT,
  TOUR_LIMITE_DEFAUT,
  TOUR_LIMITE_MAX,
  type EcartsAnnules,
  type LigneDuTour,
  type MalNotesLus,
} from "@/chantiers/lecture-tour";
import { pourLeJournal } from "@/lib/journal";

// Le tour du jour (lot 6) : une seule source, la base (tour_du_jour, migration 20261117350000) : la règle (encore à décider,
// celle de Nouveau), la fenêtre (d'ici après-demain : TOUR_JOURS_DEFAUT, la seule constante, celle de la base) et l'ordre (le jour d'échéance, puis la note) sont les siens. Le bouton de l'accueil lit son
// total (lireNombreDuTour), l'écran ses lignes (lireTourDuJour) : le même nombre, toujours.

type Client = SupabaseClient<Database>;

export type TourDuJour = {
  jour: string;
  /** Les bons encore à décider (le nombre de la base, sans plafond). */
  total: number;
  /** Les clés des bons lus (jusqu'à cent) : une décision prise ailleurs entre-temps se saute. */
  encore: string[];
  /**
   * Les bons, dans l'ordre de la base (les quarante-huit premiers) : le tour s'y compose (sans les passées du jour), et la carte
   * affichée prend sa ligne relue après chaque geste (décisions à jour).
   */
  lignes: LigneDuTour[];
  /** Les bons au-delà des lignes lues (« Continuer »). */
  suite: number;
  /** Les nombres de la fin : les listes à trier et appels d'offres à décider (ceux de la phrase du matin). */
  aTrier: number;
  offresADecider: number;
  /** La carte groupée des chantiers pressés notés 2 ou moins (son nombre vrai, ses premières lignes, son empreinte). */
  malNotes: MalNotesLus;
};

/** Les lignes passées à l'écran : de quoi composer quatre tours de douze sans relire. */
export const LIGNES_DU_TOUR = 4 * TOUR_LIMITE_DEFAUT;

/** L'écran du tour : une lecture (cent bons au plus, cinquante mal notés) ; les quarante-huit premiers bons vont à l'écran. */
export async function lireLeTour(client: Client, entreprises: ChoixEntreprises): Promise<TourDuJour> {
  const lu = await lireTourDuJour(client, { entreprises, jours: TOUR_JOURS_DEFAUT, limite: TOUR_LIMITE_MAX });
  return {
    jour: lu.jour,
    total: lu.total,
    encore: lu.lignes.map((l) => l.cle),
    lignes: lu.lignes.slice(0, LIGNES_DU_TOUR),
    suite: lu.suite,
    aTrier: lu.aTrier,
    offresADecider: lu.offresADecider,
    malNotes: lu.malNotes,
  };
}

/**
 * Les nombres du bouton de l'accueil (le total seul, aucune ligne) : les bons, douze au plus (le nombre que le tour montrera),
 * et les mal notés (la carte groupée, en plus) ; null : lecture manquée (pas de bouton).
 */
export async function nombreDuTour(client: Client, entreprises: ChoixEntreprises): Promise<{ bons: number; malNotes: number } | null> {
  try {
    const n = await lireNombresDuTour(client, entreprises, TOUR_JOURS_DEFAUT);
    return { bons: Math.min(n.bons, TOUR_LIMITE_DEFAUT), malNotes: n.malNotes };
  } catch (error) {
    console.error("Aujourd'hui : nombre du tour", pourLeJournal(error));
    return null;
  }
}

/** « Annuler » de l'écart groupé, avec les chantiers rendus à trier. */
export type AnnulationGroupee = EcartsAnnules & { chantiers: number };

/**
 * « Annuler » de l'écart groupé (relecteur, 17.11.2026) : annulerLesEcarts (lecture-tour.ts) rend les décisions et les gestes ;
 * la fin du tour compte des chantiers. La base les rend dans la même réponse (`chantiers` de tri_annuler_gestes : les chantiers
 * dont une décision a vraiment été défaite, sans ceux repris depuis ni ceux d'un écart déjà défait ailleurs) : on les relève au
 * passage, sans seconde lecture ni seconde écriture. Absents : 0 (la fin ne dit alors aucun chantier laissé dans la liste).
 */
export async function annulerLeGroupe(client: Client, gestes: readonly string[]): Promise<AnnulationGroupee | { error: string }> {
  let chantiers = 0;
  const releve = {
    rpc: async (...args: Parameters<Client["rpc"]>) => {
      const reponse = await client.rpc(...args);
      const c = (reponse.data as { chantiers?: unknown } | null)?.chantiers;
      chantiers = Array.isArray(c) ? c.length : 0;
      return reponse;
    },
  } as unknown as Client;
  const r = await annulerLesEcarts(releve, gestes);
  return "error" in r ? r : { ...r, chantiers };
}
