import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Les décisions du jour, une par geste (le Mètre, le nombre « décidés aujourd'hui » de la pastille et du compteur) : les
// lignes de project_company_triage écrites par un geste de la v4.0 (origine « entreprise »), hors mise de côté en bloc (visa),
// décidées depuis minuit à Zurich. Un geste pour trois entreprises compte une fois ; avec une entreprise choisie, seulement les
// gestes qui ont décidé pour elle. Un geste annulé n'a plus de ligne : il ne compte pas, et une annulation n'est pas une
// décision. Une décision d'avant remise par l'annulation garde sa date (elle compte si elle était d'aujourd'hui).
// La fonction SQL day_counts compte encore l'ancien résumé (project_triage) : computeDayCounts remplace ce seul nombre.

export type LigneDuJour = {
  company_id: string | null;
  decision: string;
  reason: string | null;
  geste: string;
  decided_at: string;
  origine: string;
  liasse: string | null;
};

export type GesteDuJour = { geste: string; decision: "garder" | "ecarter" | "plus_tard"; reason: string | null; decidedAt: string };

const DECISIONS = new Set(["garder", "ecarter", "plus_tard"]);

/** Les gestes du jour, dans l'ordre de leur heure (module pur). */
export function gestesDuJour(lignes: readonly LigneDuJour[], depuis: string, entreprise: string | null): GesteDuJour[] {
  const vus = new Map<string, GesteDuJour>();
  for (const l of lignes) {
    if (l.origine !== "entreprise" || l.liasse !== null || !DECISIONS.has(l.decision)) continue;
    if (Date.parse(l.decided_at) < Date.parse(depuis)) continue;
    if (entreprise && l.company_id !== entreprise) continue;
    if (!vus.has(l.geste)) vus.set(l.geste, { geste: l.geste, decision: l.decision as GesteDuJour["decision"], reason: l.reason, decidedAt: l.decided_at });
  }
  return [...vus.values()].sort((a, b) => Date.parse(a.decidedAt) - Date.parse(b.decidedAt));
}

/** Lit les gestes du jour (depuis : minuit à Zurich, instant ISO). Une erreur lève. */
export async function lireGestesDuJour(supabase: SupabaseClient<Database>, depuis: string, entreprise: string | null): Promise<GesteDuJour[]> {
  let q = supabase
    .from("project_company_triage")
    .select("company_id, decision, reason, geste, decided_at, origine, liasse")
    .eq("origine", "entreprise")
    .is("liasse", null)
    .gte("decided_at", depuis);
  if (entreprise) q = q.eq("company_id", entreprise);
  const { data, error } = await q.order("decided_at").limit(5000);
  if (error) throw new Error(`Lecture des décisions du jour impossible : ${error.message}`);
  return gestesDuJour((data ?? []) as LigneDuJour[], depuis, entreprise);
}
