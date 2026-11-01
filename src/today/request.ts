import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { computeDayCounts, computeDayPlan } from "./plan";

// Plan du jour de la requête en cours : la mise en page (pastilles) et la page partagent le même calcul (cache de React).

export const getDayCounts = cache(async () => computeDayCounts((await requireUser()).supabase));

export const getDayPlan = cache(async () => computeDayPlan((await requireUser()).supabase, new Date(), getDayCounts()));
