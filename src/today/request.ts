import { cache } from "react";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { computeDayCounts, computeDayPlan, readPlanCompanies } from "./plan";
import type { DayCounts } from "./types";

// Plan du jour de la requête en cours : la mise en page (pastilles) et la page partagent le même calcul (cache de React),
// pour le choix d'entreprise de l'appareil.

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

/** Entreprises du plan du jour, lues une fois par requête : l'accueil les passe aussi à « Cette semaine ». */
export const getPlanCompanies = cache(async () => readPlanCompanies((await requireUser()).supabase));

/** Plan du jour du choix de l'appareil ; getChoix() se résout pendant day_counts, déjà lancé : la vague 1 n'attend pas plus. */
export const getDayPlan = cache(async () => {
  const { supabase } = await requireUser();
  const counts = getDayCounts();
  const companies = getPlanCompanies();
  const choix = await getChoix();
  return computeDayPlan(supabase, new Date(), counts, companies, choix?.id ?? null);
});
