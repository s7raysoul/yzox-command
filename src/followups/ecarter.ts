import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { refusApresCoup } from "./send";
import { APRES_COUP } from "./apres-coup";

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

/**
 * « Annuler » : remet à valider les relances de cette lettre écartées par ce geste, seulement si elles le sont encore ; rend le nombre remis
 * (la base peut refuser, 55000 : le suivi s'est terminé, le chantier a été écarté entre-temps ; alors aucune).
 */
export async function remettreRelancesAValider(supabase: Client, draftId: string, ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;
  // Les identifiants reviennent du navigateur (l'état d'avant) : seulement les relances de CETTE lettre.
  const { data, error } = await supabase.from("follow_ups").update({ status: "a_valider" }).in("id", [...ids]).eq("draft_id", draftId).eq("status", "ignore").select("id");
  if (error) {
    console.error("Relances proposées non remises", { code: error.code ?? null });
    return 0;
  }
  return data?.length ?? 0;
}

/**
 * « Ne pas relancer » (la relance proposée écartée) : la relance quitte la liste sans partir, et la date de relance de sa lettre
 * ou de son offre, quand elle est arrivée (aujourd'hui ou passée), est effacée — sinon la lettre resterait « à relancer » sans
 * plus rien à faire (la tâche du matin ne repropose pas une relance déjà écartée). Une date à venir, posée par le patron, reste.
 */
export async function ecarterUneRelance(supabase: Client, followUpId: string, aujourdhui: string): Promise<{ error?: string; message?: string }> {
  const { data, error } = await supabase.from("follow_ups").update({ status: "ignore" }).eq("id", followUpId).eq("status", "a_valider").select("draft_id");
  if (error) return { error: "Impossible d'écarter cette relance." };
  if (!data?.length) return { error: await refusApresCoup(supabase, followUpId, APRES_COUP.ecarterDejaParti) };
  const draftId = data[0].draft_id;
  if (draftId) await supabase.from("offer_drafts").update({ next_action_on: null }).eq("id", draftId).lte("next_action_on", aujourdhui);
  return { message: "Écartée." };
}

/**
 * Après « Offre déposée » : plus de date de relance sur l'offre (la tâche du matin ne propose jamais de relance pour une offre :
 * elle resterait « à relancer » sans rien à faire). Seulement une offre bien déposée.
 */
export async function sansRelanceApresDepot(supabase: Client, draftId: string): Promise<void> {
  const { error } = await supabase.from("offer_drafts").update({ next_action_on: null }).eq("id", draftId).eq("kind", "offre").not("depose_le", "is", null).not("next_action_on", "is", null);
  if (error) console.error("Date de relance de l'offre déposée non effacée", { code: error.code ?? null });
}
