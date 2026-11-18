import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { APRES_COUP, relancePlusAValider } from "./apres-coup";
import { PAS_DE_RELANCE } from "./pas-de-relance";

// Les relances proposées (à valider) d'une lettre ou d'une offre dont le résultat vient d'être noté (signé, gagnée, perdue) :
// écartées dans le même geste, pour qu'aucune ne reste à envoyer (relecture du lot « ce qui manque », bloquant 1). La base les
// retirera aussi d'elle-même (migration 20261117460000) ; ce code tient avec et sans elle.

type Client = SupabaseClient<Database>;

/** Écarte les relances à valider de cette lettre ; rend leurs identifiants (pour « Annuler »), ou [] (lecture manquée : rien). */
export async function ecarterRelancesAValider(supabase: Client, draftId: string): Promise<string[]> {
  // Un écart d'office (le résultat noté) : la base le signe elle-même « office » (seul relance_ecarter signe « patron »).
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

/** Le refus de « Ne pas relancer », tel que la base le rend (relance_ecarter, public.refuser : ses phrases, ou un mot sûr). */
export function refusDeLEcart(e: { code?: string | null; message?: string | null } | null | undefined): string {
  const message = (e?.message ?? "").trim();
  // Les phrases de la base (P0002, 55000) sont celles d'APRES_COUP (apres-coup.test.ts les compare à la migration) : reconnues
  // par relancePlusAValider, jamais recopiées ici.
  if ((e?.code === "P0002" || e?.code === "55000") && relancePlusAValider(message)) return message;
  if (e?.code === "42501") return "Réservé aux membres de l'équipe.";
  if (e?.code === "PGRST202" || e?.code === "42883") return "La base n'est pas encore à jour pour ce geste : réessayez plus tard.";
  return "Impossible d'écarter cette relance : réessayez.";
}

/**
 * « Ne pas relancer » (la relance proposée écartée), en une seule fois par la base (relance_ecarter, 20261117550000, pour
 * l'équipe connectée) : la relance passe à « ignore » si elle est encore à valider, l'écart est daté et signé « par le
 * patron », et la date de relance de sa lettre, de son offre ou de son devis est effacée, arrivée ou à venir (décision du
 * 18.11.2026), jamais pour un suivi terminé (gagné, perdu, signé). Toute date présente ensuite a été posée après l'écart, par le
 * patron : c'est alors seulement que la tâche du matin reprend la relance. Seule cette fonction signe « patron » : toute autre
 * écriture qui écarte une relance est un écart d'office (la base le signe elle-même).
 */
export async function ecarterLaRelance(supabase: Client, followUpId: string): Promise<{ error?: string; message?: string }> {
  // L'entreprise de la relance (celle de sa lettre ou de son devis) : la base la revérifie.
  const { data: f, error: lecture } = await supabase.from("follow_ups").select("draft_id, quote_id").eq("id", followUpId).maybeSingle();
  if (lecture) return { error: "Impossible d'écarter cette relance : réessayez." };
  if (!f) return { error: APRES_COUP.introuvable };
  const { data: chez } = f.draft_id
    ? await supabase.from("offer_drafts").select("company_id").eq("id", f.draft_id).maybeSingle()
    : await supabase.from("quotes").select("company_id").eq("id", f.quote_id ?? "").maybeSingle();
  const entreprise = chez?.company_id ?? null;
  if (!entreprise) return { error: APRES_COUP.introuvable };
  const { error } = await supabase.rpc("relance_ecarter", { p_relance: followUpId, p_entreprise: entreprise });
  if (error) return { error: refusDeLEcart(error) };
  return { message: PAS_DE_RELANCE };
}

/**
 * Après « Offre déposée » : plus de date de relance sur l'offre (la tâche du matin ne propose jamais de relance pour une offre :
 * elle resterait « à relancer » sans rien à faire). Seulement une offre bien déposée.
 */
export async function sansRelanceApresDepot(supabase: Client, draftId: string): Promise<void> {
  const { error } = await supabase.from("offer_drafts").update({ next_action_on: null }).eq("id", draftId).eq("kind", "offre").not("depose_le", "is", null).not("next_action_on", "is", null);
  if (error) console.error("Date de relance de l'offre déposée non effacée", { code: error.code ?? null });
}
