import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { lireLigne, type LigneBrute, type LigneChantier } from "./rail";
import type { ChoixEntreprises } from "./lecture";

// « Faire le tour » (lot 6) : la lecture tour_du_jour (migration 20261117350000) : les décisions les plus pressées du jour,
// rangées par la base (migration 20261117420000 : le jour de l'échéance, puis la meilleure note, puis l'heure de l'échéance,
// puis la clé), pour un choix d'entreprises. Le total (sans plafond) est le nombre du bouton de l'accueil ; limite = 0 le lit
// seul. Chaque ligne dit aussi qui a déposé (deposant, deposant_qualite). Lue avec le client de l'utilisateur.

type Client = SupabaseClient<Database>;

/** La fenêtre (jours) : celle de « Se termine bientôt » ; la base accepte de 0 à 60. */
export const TOUR_JOURS_DEFAUT = 7;
export const TOUR_JOURS_MAX = 60;
/** Les lignes rendues : douze par défaut (maquette D) ; la base accepte de 0 à 100. */
export const TOUR_LIMITE_DEFAUT = 12;
export const TOUR_LIMITE_MAX = 100;

/**
 * Qui a déposé, tel que l'avis le dit (rien d'inventé) : l'adjudicateur d'un appel d'offres ; le maître d'ouvrage d'une mise à
 * l'enquête, sinon son requérant. null quand l'avis ne le dit pas (les mises à l'enquête de Genève et de Vaud).
 */
export type QualiteDeposant = "adjudicateur" | "maitre_ouvrage" | "requerant";
export type LigneDuTour = LigneChantier & { deposant: string | null; deposantQualite: QualiteDeposant | null };

export type TourLu = { jour: string; total: number; lignes: LigneDuTour[] };

const QUALITES: readonly string[] = ["adjudicateur", "maitre_ouvrage", "requerant"];

function lireLigneDuTour(brute: LigneBrute & { deposant?: unknown; deposant_qualite?: unknown }): LigneDuTour {
  const deposant = typeof brute.deposant === "string" && brute.deposant.trim() !== "" ? brute.deposant : null;
  const qualite = typeof brute.deposant_qualite === "string" && QUALITES.includes(brute.deposant_qualite)
    ? (brute.deposant_qualite as QualiteDeposant)
    : null;
  return { ...lireLigne(brute), deposant, deposantQualite: deposant ? qualite : null };
}

/**
 * Le tour du jour : total (toutes les décisions pressées) et les `limite` premières lignes, avec les champs de chantiers_page.
 * Une réponse incomplète ou coupée lève une erreur (comme lireListe).
 */
export async function lireTourDuJour(
  client: Client,
  { entreprises, jours = TOUR_JOURS_DEFAUT, limite = TOUR_LIMITE_DEFAUT }: { entreprises?: ChoixEntreprises; jours?: number; limite?: number } = {},
): Promise<TourLu> {
  const fenetre = Math.min(Math.max(0, Math.floor(jours)), TOUR_JOURS_MAX);
  const plafond = Math.min(Math.max(0, Math.floor(limite)), TOUR_LIMITE_MAX);
  const { data, error } = await client.rpc("tour_du_jour", {
    p_companies: entreprises && entreprises.length > 0 ? [...entreprises] : undefined,
    p_jours: fenetre,
    p_limite: plafond,
  });
  if (error) throw new Error(`Lecture du tour impossible : ${error.message}`);
  const tour = (data ?? {}) as { jour?: unknown; total?: unknown; lignes?: unknown };
  if (typeof tour.jour !== "string" || typeof tour.total !== "number" || !Array.isArray(tour.lignes)) {
    throw new Error("Lecture du tour impossible : réponse incomplète.");
  }
  const attendues = Math.min(plafond, tour.total);
  if (tour.lignes.length !== attendues) throw new Error(`Lecture du tour coupée : ${tour.lignes.length} lignes reçues sur ${attendues} annoncées.`);
  return { jour: tour.jour, total: tour.total, lignes: (tour.lignes as LigneBrute[]).map(lireLigneDuTour) };
}

/** Le nombre du bouton de l'accueil seul (aucune ligne lue). */
export async function lireNombreDuTour(client: Client, entreprises?: ChoixEntreprises, jours = TOUR_JOURS_DEFAUT): Promise<number> {
  return (await lireTourDuJour(client, { entreprises, jours, limite: 0 })).total;
}
