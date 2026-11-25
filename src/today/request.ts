import { headers } from "next/headers";
import { cache } from "react";
import { lancerAccueil, type LecturesAccueil } from "@/chantiers/lecture-accueil";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { ENTETE_ADRESSE } from "@/lib/apres-connexion";
import { getProfile, requireUser } from "@/lib/auth";
import { aSonTour, enDernier } from "@/lib/supabase/file-lectures";
import { calculerPastille } from "./pastille";
import { computeDayCounts, computeRappels, dayCountsDe, readPlanCompanies } from "./plan";
import type { DayCounts } from "./types";

// Décomptes et plan du jour de la requête en cours (pastilles de la mise en page, anciens écrans, et la partie « Aussi à faire »
// de l'écran Aujourd'hui), pour le choix d'entreprise de l'appareil, partagés par le cache de React. Les nombres du rail de
// l'écran Aujourd'hui viennent, eux, de chantiers_page (src/chantiers/lecture.ts) : les deux sources ne se mélangent pas. Ses
// nombres du matin aussi (nombresDesChiffres) : la lecture « À trier » les rend déjà, ils ne sont pas relus.

/** La requête en cours est-elle celle de l'écran Aujourd'hui (l'adresse « / », posée par le proxy pour requireUser) ? */
async function surLAccueil() {
  const adresse = (await headers()).get(ENTETE_ADRESSE) ?? "";
  return adresse.split("?")[0] === "/";
}

/**
 * Les lectures de l'écran Aujourd'hui pour le choix de l'appareil : l'accueil en une lecture (src/chantiers/lecture-accueil.ts),
 * lancée une fois par requête. La page en tire tous ses blocs ; la mise en page en tire les décomptes de la pastille
 * (getDayCounts), sans relire day_counts. Toujours une lecture de l'écran, jamais « en dernier », qui que ce soit qui la
 * demande le premier.
 */
export const getAccueil = cache(async (): Promise<LecturesAccueil> => {
  const [{ supabase }, choix] = await Promise.all([requireUser(), getChoix()]);
  return aSonTour(() => lancerAccueil(supabase, choix ? [choix.id] : null));
});

/**
 * Décomptes du choix de l'appareil. Sur l'écran Aujourd'hui, ils viennent de la lecture de l'accueil (qui rend day_counts
 * pour le jour et l'entreprise de l'écran) : pas de seconde lecture. Si cette lecture a échoué, rien n'est relu derrière une
 * base qui ne répond pas : les décomptes manquent (lève ; la pastille d'avant reste). Ailleurs, ou dans le repli sur les
 * lectures d'avant (la base ne connaît pas la fonction accueil) : day_counts part sur le cookie brut (sans attendre la
 * lecture des entreprises), en même temps que getChoix() ; si le choix validé diffère (cookie abîmé, entreprise inactive,
 * moins de 2 actives), la réponse porte déjà « toutes » (égal à day_counts sans entreprise) : aucun aller-retour de plus.
 */
export const getDayCounts = cache(async (): Promise<DayCounts> => {
  if (await surLAccueil()) {
    const lectures = await getAccueil();
    const [duJour, repli, choix] = await Promise.all([lectures.duJour, lectures.repli, getChoix()]);
    if (duJour) return dayCountsDe(duJour.dayCounts, choix?.id ?? null);
    if (!repli) throw new Error("Décomptes du jour : la lecture de l'accueil a échoué.");
  }
  const [{ supabase }, brut] = await Promise.all([requireUser(), getEntrepriseAppareil()]);
  const [counts, choix] = await Promise.all([computeDayCounts(supabase, new Date(), brut), getChoix()]);
  if ((choix?.id ?? null) === counts.entreprise) return counts;
  return { ...(counts.toutes ?? counts), entreprise: null, toutes: null };
});

/**
 * La pastille de l'icône : toutes les entreprises, depuis minuit à Zurich, comme l'alerte (pastilleDuJour), en une lecture
 * lourde (calculerPastille, src/today/pastille.ts). Sur l'écran Aujourd'hui, les décomptes sont ceux de la lecture de l'accueil
 * et les nombres des avis sont gardés une minute ; ailleurs, la fonction pastille rend tout.
 */
export const getPastille = cache(async () => {
  const [{ supabase, user }, accueil] = await Promise.all([requireUser(), surLAccueil()]);
  // Le cache n'est rempli et servi que pour un membre de l'équipe (un profil, comme is_team_member() dans la base).
  const membre = Boolean(await getProfile(supabase, user.id));
  // En dernier dans la file des lectures lourdes : la pastille n'est sur aucun écran, elle ne passe devant aucune lecture de la
  // page (la lecture de l'accueil, partagée, reste une lecture de l'écran : aSonTour).
  return enDernier(() => calculerPastille({ client: supabase, membre, surLAccueil: accueil, decomptes: () => getDayCounts() }));
});

/** Entreprises du plan du jour, lues une fois par requête. */
export const getPlanCompanies = cache(async () => readPlanCompanies((await requireUser()).supabase));

/**
 * Rappels de « Aussi à faire » (écran Aujourd'hui) du choix de l'appareil. Les choses à faire et les décomptes viennent de la
 * lecture de l'accueil quand elle les a rendus (aucune lecture lourde de plus) ; sinon (repli sur les lectures d'avant)
 * day_gestures est lu ici, en dernier dans la file, avec les décomptes de la mise en page. null : l'accueil a échoué.
 */
export const getRappels = cache(async () => {
  const { supabase } = await requireUser();
  const [choix, lectures] = await Promise.all([getChoix(), getAccueil()]);
  const [duJour, repli] = await Promise.all([lectures.duJour, lectures.repli]);
  const entreprise = choix?.id ?? null;
  if (duJour) {
    return computeRappels(supabase, new Date(), Promise.resolve(dayCountsDe(duJour.dayCounts, entreprise)), getPlanCompanies(), entreprise, { jour: duJour.jour, lignes: duJour.dayGestures });
  }
  if (!repli) return null;
  return enDernier(() => computeRappels(supabase, new Date(), getDayCounts(), getPlanCompanies(), entreprise));
});
