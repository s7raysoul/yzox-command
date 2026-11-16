import { cache } from "react";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { getProfile, requireUser } from "@/lib/auth";
import { DEPUIS_LA_COLLECTE_DU_MATIN, lireNombresDeLaPastilleEnCache, lireNombresDuMatin, pastilleDuJour } from "./nombres-du-matin";
import { computeDayCounts, computeRappels, readPlanCompanies } from "./plan";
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

/**
 * Les nombres du matin de la requête en cours (src/today/nombres-du-matin.ts), pour ces entreprises (null : toutes ; la
 * pastille et l'alerte comptent toutes les entreprises). L'écran Aujourd'hui peut les lire avec le choix de l'appareil.
 */
export const getNombresDuMatin = cache(async (entreprise: string | null = null) => {
  const { supabase } = await requireUser();
  // Depuis la collecte de ce matin, si elle est faite (sinon 0, et nombres.collecte dit pourquoi : phraseCollecteDuMatin).
  return lireNombresDuMatin(supabase, entreprise ? [entreprise] : null, DEPUIS_LA_COLLECTE_DU_MATIN);
});

/**
 * La pastille de l'icône : toutes les entreprises, depuis minuit à Zurich, comme l'alerte (pastilleDuJour). Les nombres des
 * avis sont gardés une minute (lireNombresDeLaPastilleEnCache) ; les décomptes du jour sont ceux de la page.
 */
export const getPastille = cache(async () => {
  const { supabase, user } = await requireUser();
  // Le cache n'est rempli et servi que pour un membre de l'équipe (un profil, comme is_team_member() dans la base).
  const membre = Boolean(await getProfile(supabase, user.id));
  const [counts, nombres] = await Promise.all([getDayCounts(), lireNombresDeLaPastilleEnCache(supabase, { membre })]);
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
