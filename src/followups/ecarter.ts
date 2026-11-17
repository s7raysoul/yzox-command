import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Les relances proposées (à valider) d'une lettre ou d'une offre dont le résultat vient d'être noté (signé, gagnée, perdue) :
// écartées dans le même geste, pour qu'aucune ne reste à envoyer (relecture du lot « ce qui manque », bloquant 1). La base les
// retirera aussi d'elle-même (migration 20261117460000) ; ce code tient avec et sans elle.

type Client = SupabaseClient<Database>;

/** Écarte les relances à valider de cette lettre ; rend leurs identifiants (pour « Annuler »), ou [] (lecture manquée : rien). */
export async function ecarterRelancesAValider(supabase: Client, draftId: string): Promise<string[]> {
  const { data, error } = await supabase.from("follow_ups").update({ status: "ignore" }).eq("draft_id", draftId).eq("status", "a_valider").select("id");
  if (error) {
    console.error("Relances proposées non écartées", { code: error.code ?? null });
    return [];
  }
  return (data ?? []).map((r) => r.id);
}

/** « Annuler » : remet à valider les relances écartées par ce geste, seulement si elles le sont encore. */
export async function remettreRelancesAValider(supabase: Client, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from("follow_ups").update({ status: "a_valider" }).in("id", [...ids]).eq("status", "ignore");
  if (error) console.error("Relances proposées non remises", { code: error.code ?? null });
}
