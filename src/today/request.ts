import { cache } from "react";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { computeDayCounts, computeDayPlan, readPlanCompanies } from "./plan";
import type { DayCounts } from "./types";

// Décomptes et plan du jour de la requête en cours (pastilles de la mise en page, anciens écrans, et la partie « Aussi à faire »
// de l'écran Aujourd'hui), pour le choix d'entreprise de l'appareil, partagés par le cache de React. Les nombres du rail de
// l'écran Aujourd'hui viennent, eux, de chantiers_page (src/chantiers/lecture.ts) : les deux sources ne se mélangent pas.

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

/** Entreprises du plan du jour, lues une fois par requête. */
export const getPlanCompanies = cache(async () => readPlanCompanies((await requireUser()).supabase));

/** Plan du jour du choix de l'appareil, avec les décomptes déjà lancés par la mise en page (une seule lecture). */
export const getDayPlan = cache(async () => {
  const { supabase } = await requireUser();
  const counts = getDayCounts();
  const companies = getPlanCompanies();
  const choix = await getChoix();
  return computeDayPlan(supabase, new Date(), counts, companies, choix?.id ?? null);
});
