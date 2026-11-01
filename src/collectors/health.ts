import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/lib/database.types";

// État de la collecte, partagé par l'accueil (panneau « Sources ») et le tri des chantiers (avis « Dernière collecte le … »).

/** Au-delà de 2 jours sans collecte réussie, la collecte (ou une source) est signalée comme ancienne. */
export const STALE_MS = 48 * 3600 * 1000;

// Assez de passages pour retrouver le dernier de chaque source (5 sources, plusieurs passages par jour).
const RECENT_RUNS = 60;

export type CollectorRun = Pick<Tables<"collector_runs">, "source" | "status" | "finished_at" | "started_at" | "new_count" | "error">;

export type CollectionHealth = {
  /** Fin de la dernière collecte réussie, toutes sources confondues ; null si aucune n'a jamais réussi. */
  lastSuccessAt: string | null;
  /** Aucune collecte réussie depuis plus de STALE_MS : des chantiers récents manquent peut-être. */
  stale: boolean;
  /** Dernier passage de chaque source (réussi ou non), pour le détail par source. */
  lastRuns: Map<string, CollectorRun>;
};

export async function collectionHealth(supabase: SupabaseClient<Database>, now = Date.now()): Promise<CollectionHealth> {
  const [runs, success] = await Promise.all([
    supabase
      .from("collector_runs")
      .select("source, status, finished_at, started_at, new_count, error")
      .order("started_at", { ascending: false })
      .limit(RECENT_RUNS),
    supabase
      .from("collector_runs")
      .select("finished_at")
      .eq("status", "success")
      .not("finished_at", "is", null)
      .order("finished_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  // Dernier passage par source (la liste est triée du plus récent au plus ancien).
  const lastRuns = new Map<string, CollectorRun>();
  for (const run of runs.data ?? []) {
    if (!lastRuns.has(run.source)) lastRuns.set(run.source, run);
  }

  const lastSuccessAt = success.data?.finished_at ?? null;
  const stale = !lastSuccessAt || now - Date.parse(lastSuccessAt) > STALE_MS;
  return { lastSuccessAt, stale, lastRuns };
}
