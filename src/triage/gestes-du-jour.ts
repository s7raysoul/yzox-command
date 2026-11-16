import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Les décisions du jour, une par geste (le Mètre, le nombre « décidés aujourd'hui » de la pastille et du compteur), lues par la
// fonction SQL tri_gestes_du_jour (migration 20261115200000) : un geste de la v4.0 par ligne (origine « entreprise »), hors mise
// de côté en bloc, décidé ce jour-là à Zurich ; avec une entreprise, les gestes qui ont décidé pour elle. Un geste annulé n'a
// plus de ligne : une annulation n'est pas une décision.
//
// Le nombre vient du compte exact rendu par la base (en-tête Content-Range), jamais de la longueur de la liste : l'API rend au
// plus 1 000 lignes (supabase/config.toml, max_rows). La liste sert au Mètre (les 20 premiers) et au dernier motif d'écart.
// Une erreur lève : jamais un « 0 » affiché à la place d'une lecture manquée.

export type GesteDuJour = { geste: string; decision: "garder" | "ecarter" | "plus_tard"; reason: string | null; decidedAt: string };

export type GestesDuJour = { total: number; gestes: GesteDuJour[] };

const DECISIONS = new Set(["garder", "ecarter", "plus_tard"]);

/** Lit la réponse de tri_gestes_du_jour (module pur) ; total : le compte exact, sinon le nombre de lignes. */
export function lireGestes(data: unknown, count: number | null): GestesDuJour {
  const lignes = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  const gestes = lignes.flatMap((l) =>
    typeof l.geste === "string" && typeof l.decision === "string" && DECISIONS.has(l.decision) && typeof l.decided_at === "string"
      ? [{ geste: l.geste, decision: l.decision as GesteDuJour["decision"], reason: typeof l.reason === "string" ? l.reason : null, decidedAt: l.decided_at }]
      : [],
  );
  return { total: count ?? gestes.length, gestes };
}

/** Les gestes d'un jour (AAAA-MM-JJ, à Zurich), pour une entreprise ou toutes. Une erreur lève. */
export async function lireGestesDuJour(supabase: SupabaseClient<Database>, jour: string, entreprise: string | null): Promise<GestesDuJour> {
  const { data, error, count } = await supabase.rpc(
    "tri_gestes_du_jour",
    { p_jour: jour, ...(entreprise ? { p_entreprise: entreprise } : {}) },
    { count: "exact" },
  );
  if (error) throw new Error(`Lecture des décisions du jour impossible : ${error.message}`);
  return lireGestes(data, count);
}
