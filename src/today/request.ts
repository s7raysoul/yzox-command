import { cache } from "react";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { getProfile, requireUser } from "@/lib/auth";
import { enDernier } from "@/lib/supabase/file-lectures";
import { lireNombresDeLaPastilleEnCache, pastilleDuJour } from "./nombres-du-matin";
import { computeDayCounts, computeRappels, readPlanCompanies } from "./plan";
import type { DayCounts } from "./types";

// Décomptes et plan du jour de la requête en cours (pastilles de la mise en page, anciens écrans, et la partie « Aussi à faire »
// de l'écran Aujourd'hui), pour le choix d'entreprise de l'appareil, partagés par le cache de React. Les nombres du rail de
// l'écran Aujourd'hui viennent, eux, de chantiers_page (src/chantiers/lecture.ts) : les deux sources ne se mélangent pas. Ses
// nombres du matin aussi (nombresDesChiffres) : la lecture « À trier » les rend déjà, ils ne sont pas relus.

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

/**
 * La pastille de l'icône : toutes les entreprises, depuis minuit à Zurich, comme l'alerte (pastilleDuJour). Les nombres des
 * avis sont gardés une minute (lireNombresDeLaPastilleEnCache) ; les décomptes du jour sont ceux de la page.
 */
export const getPastille = cache(async () => {
  const { supabase, user } = await requireUser();
  // Le cache n'est rempli et servi que pour un membre de l'équipe (un profil, comme is_team_member() dans la base).
  const membre = Boolean(await getProfile(supabase, user.id));
  // En dernier dans la file des lectures lourdes : la pastille n'est sur aucun écran, elle ne passe devant aucune lecture de la page.
  const [counts, nombres] = await enDernier(() => Promise.all([getDayCounts(), lireNombresDeLaPastilleEnCache(supabase, { membre })]));
  return pastilleDuJour(counts.toutes ?? counts, nombres);
});

/** Entreprises du plan du jour, lues une fois par requête. */
export const getPlanCompanies = cache(async () => readPlanCompanies((await requireUser()).supabase));

/** Rappels de « Aussi à faire » (écran Aujourd'hui) du choix de l'appareil, avec les décomptes déjà lancés par la mise en page. */
export const getRappels = cache(async () => {
  const { supabase } = await requireUser();
  const choix = await getChoix();
  return computeRappels(supabase, new Date(), getDayCounts(), getPlanCompanies(), choix?.id ?? null);
});
