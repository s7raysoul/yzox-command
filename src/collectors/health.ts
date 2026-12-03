import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";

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

/**
 * Le début de la phrase gardée dans un passage partiel (collector_runs.error d'un passage « success », src/collectors/run.ts) :
 * tous les avis lus sont enregistrés, il manque des communes ou des avis PDF, repris au passage suivant.
 */
export const PASSAGE_PARTIEL = "Collecte partielle";

/**
 * Le début de la phrase gardée dans un passage lu par un chemin de secours (collector_runs.error d'un passage « success »,
 * src/collectors/run.ts) : l'adresse habituelle de la source est en panne, les avis ont été lus autrement, tous enregistrés.
 * Un tel passage est complet : la collecte suivante repart de lui, comme d'un passage sans phrase.
 */
export const CHEMIN_DE_SECOURS = "Chemin de secours";

/** Un passage lu par un chemin de secours : sa phrase, sans le « Chemin de secours : » du début ; null pour tout autre passage. */
export function phraseDuSecours(run: { status: string; error?: string | null }): string | null {
  if (run.status !== "success" || !run.error?.startsWith(CHEMIN_DE_SECOURS)) return null;
  const reste = run.error.slice(CHEMIN_DE_SECOURS.length).replace(/^\s*:\s*/, "").replace(/\s+/g, " ").trim();
  return reste ? `${reste.charAt(0).toUpperCase()}${reste.slice(1)}` : "Lu par un chemin de secours : l'adresse habituelle est en panne.";
}

/**
 * Un passage partiel : sa phrase en mots simples, sans le « Collecte partielle : » du début (« Le service des communes ne
 * répondait plus (12 communes à retrouver) ; la suite sera reprise à la prochaine collecte. ») ; null pour tout autre passage
 * (réussi sans réserve, en échec, en cours).
 */
export function phraseDuPassagePartiel(run: { status: string; error?: string | null }): string | null {
  if (run.status !== "success" || !run.error?.startsWith(PASSAGE_PARTIEL)) return null;
  const reste = run.error.slice(PASSAGE_PARTIEL.length).replace(/^\s*:\s*/, "").replace(/\s+/g, " ").trim();
  return reste ? `${reste.charAt(0).toUpperCase()}${reste.slice(1)}` : "La suite sera reprise à la prochaine collecte.";
}

/**
 * Les sources dont le dernier passage, commencé aujourd'hui (à Zurich), est partiel : l'accueil et le récapitulatif le disent
 * (jamais « tout va bien » sans nuance, jamais « en échec »). Dans l'ordre des passages lus.
 */
export function sourcesPartiellesDuJour(derniers: Iterable<Pick<CollectorRun, "source" | "status" | "started_at" | "error">>, maintenant = Date.now()): string[] {
  const jour = todayZurich(new Date(maintenant));
  const codes: string[] = [];
  for (const r of derniers) {
    if (phraseDuPassagePartiel(r) && todayZurich(new Date(r.started_at)) === jour) codes.push(r.source);
  }
  return codes;
}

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
