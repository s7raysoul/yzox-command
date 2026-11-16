import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Ce que le patron voit dans les Réglages quand le matin n'a pas tout fait (lot 13) : le récapitulatif en erreur (sa tâche,
// avec son message), et l'alerte du matin pas partie (la lecture des nombres a manqué : le lot n'est pas marqué « alerté », le
// rattrapage de 6 h 15 la reprend) ; de même l'alerte d'une collecte lancée à la main, que le rattrapage ne reprend pas
// au-delà de 3 heures (elle serait périmée) : son échec est dit, pas repris. Sur les dernières 24 heures ; un récapitulatif de
// test ne compte pas.

type Client = SupabaseClient<Database>;

export type Echec = { le: string; message: string };
/** L'alerte d'un lot qui n'est pas partie : celle du matin (reprise à 6 h 15), ou après une collecte lancée à la main à `debut`. */
export type EchecAlerte = Echec & { matin: boolean; debut: string };
export type EchecsDuMatin = { recap: Echec | null; alerte: EchecAlerte | null };

type Tache = { type: string; status: string; error: string | null; result: unknown; payload: unknown; alerted_at: string | null; created_at: string };

const champs = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Les échecs du matin (module pur), d'après les dernières tâches, les plus récentes d'abord : le dernier récapitulatif (hors
 * test) s'il est en erreur ; le dernier lot (du matin ou lancé à la main) qui n'a pas pu alerter et n'a pas été repris depuis.
 */
export function echecsDesTaches(taches: readonly Tache[]): EchecsDuMatin {
  const recap = taches.find((t) => t.type === "digest" && champs(t.payload).test !== true);
  const lot = taches.find((t) => t.type === "daily" && t.alerted_at === null && typeof champs(t.result).alerte_en_echec === "string");
  return {
    recap: recap && recap.status === "error" ? { le: recap.created_at, message: recap.error ?? "Erreur inconnue." } : null,
    alerte: lot
      ? {
          le: String(champs(lot.result).alerte_en_echec_le ?? lot.created_at),
          message: String(champs(lot.result).alerte_en_echec),
          matin: champs(lot.payload).matin === true,
          debut: lot.created_at,
        }
      : null,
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

/**
 * La ligne des Réglages pour une alerte pas partie, en mots simples (le détail technique reste dans le résultat de la tâche du
 * lot, le journal des tâches) : « L'alerte de aujourd'hui à 05:20 n'est pas partie : elle sera reprise à 6 h 15. » ; après une
 * collecte lancée à la main : « L'alerte de la collecte lancée à la main hier à 15:00 n'est pas partie : elle ne sera pas
 * reprise. » `quand` dit l'instant en mots (relativeDateTime).
 */
export function texteEchecAlerte(e: EchecAlerte, quand: (iso: string) => string): string {
  if (e.matin) return `L'alerte de ${quand(e.le)} n'est pas partie : elle sera reprise à 6 h 15.`;
  return `L'alerte de la collecte lancée à la main ${quand(e.debut)} n'est pas partie : elle ne sera pas reprise. Les nouveaux avis sont dans Nouveau.`;
}

// Les refus du récapitulatif écrits pour le patron (src/digest/send.ts) : dits tels quels ; tout autre message (une lecture
// de la base, une erreur de la messagerie) est technique : une phrase simple à la place, le détail dans le journal des tâches.
const RECAP_EN_CLAIR = [/^Aucun destinataire pour le récapitulatif/, /^Aucune boîte d'envoi choisie/, /^La boîte d'envoi du récapitulatif n'est plus configurée/];

/** La ligne des Réglages pour un récapitulatif pas parti. */
export function texteEchecRecap(e: Echec, quand: (iso: string) => string): string {
  const clair = RECAP_EN_CLAIR.some((re) => re.test(e.message)) ? e.message : "une lecture ou l'envoi a échoué ; il repartira demain matin.";
  return `Le récapitulatif de ${quand(e.le)} n'est pas parti : ${clair}`;
}
