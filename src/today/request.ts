import { cache } from "react";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { computeDayCounts } from "./plan";
import type { DayCounts } from "./types";

// Décomptes du jour de la requête en cours (pastilles de la mise en page et anciens écrans), pour le choix d'entreprise de
// l'appareil, partagés par le cache de React. L'écran Aujourd'hui lit chantiers_page (src/chantiers/lecture.ts).

/**
 * Décomptes du choix de l'appareil. day_counts part sur le cookie brut (sans attendre la lecture des entreprises), en même
 * temps que getChoix() ; si le choix validé diffère (cookie abîmé, entreprise inactive, moins de 2 actives), la réponse
 * porte déjà « toutes » (égal à day_counts sans entreprise) : aucun aller-retour de plus.
 */
export const getDayCounts = cache(async (): Promise<DayCounts> => {
  const [{ supabase }, brut] = await Promise.all([requireUser(), getEntrepriseAppareil()]);
  const [counts, choix] = await Promise.all([computeDayCounts(supabase, new Date(), brut), getChoix()]);
  if ((choix?.id ?? null) === counts.entreprise) return counts;
  return { ...(counts.toutes ?? counts), entreprise: null, toutes: null };
});
