import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { refusApresCoup } from "./send";
import { APRES_COUP } from "./apres-coup";
import { PAS_DE_RELANCE } from "./pas-de-relance";
import { signePourLaRelance } from "@/quotes/garde-envoi";

// Les relances proposées (à valider) d'une lettre ou d'une offre dont le résultat vient d'être noté (signé, gagnée, perdue) :
// écartées dans le même geste, pour qu'aucune ne reste à envoyer (relecture du lot « ce qui manque », bloquant 1). La base les
// retirera aussi d'elle-même (migration 20261117460000) ; ce code tient avec et sans elle.

type Client = SupabaseClient<Database>;

/** Écarte les relances à valider de cette lettre ; rend leurs identifiants (pour « Annuler »), ou [] (lecture manquée : rien). */
export async function ecarterRelancesAValider(supabase: Client, draftId: string): Promise<string[]> {
  // Un écart d'office (le résultat noté), dit comme tel : seul un écart du patron lance le rappel d'un mois (20261117550000).
  const { data, error } = await supabase.from("follow_ups").update({ status: "ignore", ecartee_par: "office" }).eq("draft_id", draftId).eq("status", "a_valider").select("id");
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
 * « Ne pas relancer » (la relance proposée écartée) : la relance quitte la liste sans partir, et la date de relance de sa lettre,
 * de son offre ou de son devis est effacée, arrivée ou à venir (décision du 18.11.2026) : la date posée par l'application à
 * l'envoi ne ramène jamais la relance d'elle-même. Toute date présente ensuite a été posée après l'écart, par le patron : c'est
 * alors seulement que la tâche du matin reprend la relance (repriseDemandee). Un devis signé ou perdu, une lettre gagnée ou
 * perdue ne sont pas touchés (leur date ne compte plus, et la base garde un devis signé).
 * En attendant la fonction de la base (migration 20261117550000 : la relance écartée, la date effacée et l'écart daté, en une
 * seule écriture, avec ses refus), deux écritures d'ici : un échec de la seconde laisse la date (journal), la relance écartée.
 * `aujourdhui` ne sert plus (la date s'efface toujours) : gardé pour les appels.
 */
export async function ecarterUneRelance(supabase: Client, followUpId: string, aujourdhui?: string): Promise<{ error?: string; message?: string }> {
  void aujourdhui;
  const { data, error } = await supabase.from("follow_ups").update({ status: "ignore" }).eq("id", followUpId).eq("status", "a_valider").select("draft_id, quote_id");
  if (error) return { error: "Impossible d'écarter cette relance." };
  if (!data?.length) return { error: await refusApresCoup(supabase, followUpId, APRES_COUP.ecarterDejaParti) };
  const { draft_id: draftId, quote_id: quoteId } = data[0];
  if (draftId) {
    const { error: e } = await supabase.from("offer_drafts").update({ next_action_on: null }).eq("id", draftId).or("outcome.is.null,outcome.not.in.(gagne,perdu)");
    if (e) console.error("Date de relance de la lettre non effacée", { code: e.code ?? null });
  }
  if (quoteId) await sansRelanceDuDevis(supabase, quoteId);
  return { message: PAS_DE_RELANCE };
}

/**
 * La date de relance d'un devis encore en attente (ni signé, en ligne ou sur papier, ni gagné, ni perdu) : effacée, arrivée ou
 * à venir. Les conditions sont dans l'écriture même (un devis signé entre la lecture et l'écriture n'est pas touché). Un échec ne
 * défait pas le geste : la relance est écartée, la date reste (journal).
 */
async function sansRelanceDuDevis(supabase: Client, quoteId: string): Promise<void> {
  const { data: q, error: lecture } = await supabase.from("quotes").select("outcome, accepted_at, accepted_version, sent_version, signed_on_paper_on").eq("id", quoteId).maybeSingle();
  if (lecture || !q) {
    console.error("Date de relance du devis non effacée : lecture impossible", { code: lecture?.code ?? null });
    return;
  }
  if (q.outcome === "gagne" || q.outcome === "perdu" || signePourLaRelance(q)) return;
  const ecriture = supabase
    .from("quotes")
    .update({ next_action_on: null })
    .eq("id", quoteId)
    .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
    .is("signed_on_paper_on", null);
  // Signé en ligne entre-temps (dans la version envoyée) : la signature lue doit être celle qui est encore là.
  const signature = q.accepted_at === null ? ecriture.is("accepted_at", null) : q.accepted_version === null ? ecriture.is("accepted_version", null) : ecriture.eq("accepted_version", q.accepted_version);
  const { error } = await signature;
  if (error) console.error("Date de relance du devis non effacée", { code: error.code ?? null });
}

/**
 * Après « Offre déposée » : plus de date de relance sur l'offre (la tâche du matin ne propose jamais de relance pour une offre :
 * elle resterait « à relancer » sans rien à faire). Seulement une offre bien déposée.
 */
export async function sansRelanceApresDepot(supabase: Client, draftId: string): Promise<void> {
  const { error } = await supabase.from("offer_drafts").update({ next_action_on: null }).eq("id", draftId).eq("kind", "offre").not("depose_le", "is", null).not("next_action_on", "is", null);
  if (error) console.error("Date de relance de l'offre déposée non effacée", { code: error.code ?? null });
}
