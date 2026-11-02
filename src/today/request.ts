import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { computeDayCounts, computeDayPlan, readPlanCompanies } from "./plan";

// Plan du jour de la requête en cours : la mise en page (pastilles) et la page partagent le même calcul (cache de React).

export const getDayCounts = cache(async () => computeDayCounts((await requireUser()).supabase));

/** Entreprises du plan du jour, lues une fois par requête : l'accueil les passe aussi à « Cette semaine ». */
export const getPlanCompanies = cache(async () => readPlanCompanies((await requireUser()).supabase));

export const getDayPlan = cache(async () => computeDayPlan((await requireUser()).supabase, new Date(), getDayCounts(), getPlanCompanies()));
