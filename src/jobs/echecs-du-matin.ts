import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Ce que le patron voit dans les Réglages quand le matin n'a pas tout fait (lot 13) : le récapitulatif en erreur (sa tâche,
// avec son message), et l'alerte du matin pas partie (la lecture des nombres a manqué : le lot n'est pas marqué « alerté », le
// rattrapage de 6 h 15 la reprend). Sur les dernières 24 heures ; un récapitulatif de test ne compte pas.

type Client = SupabaseClient<Database>;

export type Echec = { le: string; message: string };
export type EchecsDuMatin = { recap: Echec | null; alerte: Echec | null };

type Tache = { type: string; status: string; error: string | null; result: unknown; payload: unknown; alerted_at: string | null; created_at: string };

const champs = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Les échecs du matin (module pur), d'après les dernières tâches, les plus récentes d'abord : le dernier récapitulatif (hors
 * test) s'il est en erreur ; la dernière tâche du matin qui n'a pas pu alerter et n'a pas été reprise depuis.
 */
export function echecsDesTaches(taches: readonly Tache[]): EchecsDuMatin {
  const recap = taches.find((t) => t.type === "digest" && champs(t.payload).test !== true);
  const lot = taches.find((t) => t.type === "daily" && champs(t.payload).matin === true);
  const echecAlerte = lot && lot.alerted_at === null ? champs(lot.result).alerte_en_echec : undefined;
  return {
    recap: recap && recap.status === "error" ? { le: recap.created_at, message: recap.error ?? "Erreur inconnue." } : null,
    alerte: typeof echecAlerte === "string" ? { le: String(champs(lot!.result).alerte_en_echec_le ?? lot!.created_at), message: echecAlerte } : null,
  };
}

/** Lit les échecs des dernières 24 heures (client de l'équipe : la lecture des tâches lui est permise). Une lecture manquée : rien. */
export async function lireEchecsDuMatin(client: Client, maintenant = Date.now()): Promise<EchecsDuMatin> {
  const { data, error } = await client
    .from("jobs")
    .select("type, status, error, result, payload, alerted_at, created_at")
    .in("type", ["digest", "daily"])
    .gte("created_at", new Date(maintenant - 24 * 3600_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    console.error("Réglages : tâches du matin illisibles :", error.message);
    return { recap: null, alerte: null };
  }
  return echecsDesTaches((data ?? []) as Tache[]);
}
