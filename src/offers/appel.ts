import type { SupabaseClient } from "@supabase/supabase-js";
import { callFollowUp, type CallResponse } from "@/contacts/send";
import type { Database } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";
import { draftBlockers, type ReadinessRow } from "./readiness";
import { RELANCE_MAX_JOURS, relanceChoisie } from "./relance";
import { commonMessageBlocker } from "./send";
import { ENVOI_EN_COURS } from "./texte-envoi";

// « J'ai appelé » (lot 4) : une lettre par téléphone sort de « à faire » quand l'appel est noté, avec son résultat ; le suivi
// et la relance suivent, comme pour l'ancien message commun (contacts/send.ts, callFollowUp). Aucun texte écrit par l'IA, aucun
// envoi à un tiers.

type Client = SupabaseClient<Database>;

/** Les résultats d'un appel, tels que l'écran les propose. */
export const RESULTATS_APPEL = ["repondu", "messagerie", "rappeler", "pas_interesse"] as const;
export type ResultatAppel = (typeof RESULTATS_APPEL)[number];

export const LIBELLES_RESULTAT: Record<ResultatAppel, string> = {
  repondu: "Il a répondu",
  messagerie: "Messagerie",
  rappeler: "Rappeler le …",
  pas_interesse: "Pas intéressé",
};

// Les mêmes règles de suivi que l'ancien message commun (callFollowUp) : répondu → réponse, prochaine action dans 3 jours ;
// messagerie → toujours en attente, rappel dans 2 jours ; rappeler → la date choisie ; pas intéressé → perdu, plus d'action.
const REPONSE: Record<ResultatAppel, CallResponse> = { repondu: "interesse", messagerie: "injoignable", rappeler: "rappeler", pas_interesse: "pas_interesse" };

/**
 * Note l'appel d'une lettre par téléphone : seulement une lettre par téléphone encore à faire (brouillon ou prête, jamais
 * partie ni en cours d'envoi), que la fenêtre fermée ou un message commun n'empêchent pas. Une seule écriture : envoyée, « par
 * téléphone », le résultat, la prochaine action et la note.
 */
export async function noterAppel(
  supabase: Client,
  draftId: string,
  { resultat, date }: { resultat: unknown; date?: unknown },
  aujourdhui = todayZurich(),
): Promise<{ error?: string; message?: string; projectId?: string }> {
  if (typeof resultat !== "string" || !(RESULTATS_APPEL as readonly string[]).includes(resultat)) return { error: "Choisissez comment s'est passé l'appel." };
  // « Rappeler le … » : les mêmes bornes qu'une date de relance (de demain à six mois).
  if (resultat === "rappeler") {
    const choisie = relanceChoisie(date, aujourdhui);
    if ("error" in choisie || !choisie.date) return { error: `Choisissez la date du rappel, entre demain et dans ${RELANCE_MAX_JOURS} jours.` };
  }
  const suivi = callFollowUp(REPONSE[resultat as ResultatAppel], typeof date === "string" ? date : null, aujourdhui);
  if ("error" in suivi) return { error: suivi.error };

  const { data: d } = await supabase.from("offer_drafts").select("id, kind, channel, status, sent_at, send_error, project_id, company_id").eq("id", draftId).maybeSingle();
  if (!d || d.kind !== "prise_de_contact") return { error: "Lettre introuvable." };
  if (d.channel !== "telephone") return { error: "Cette lettre ne part pas par téléphone." };
  if (d.sent_at || d.status === "envoye" || d.send_error === ENVOI_EN_COURS) return { error: "L'appel de cette lettre est déjà noté." };
  if (d.status !== "brouillon" && d.status !== "pret") return { error: "Cette lettre a été écartée." };
  const { data: lignes, error } = await supabase.rpc("draft_readiness", { p_today: aujourdhui, p_draft: draftId });
  if (error) return { error: "Vérification de la lettre impossible : réessayez." };
  const bloque = (lignes?.[0] as ReadinessRow | undefined) ? draftBlockers(lignes![0] as ReadinessRow).find((c) => c.cause === "fenetre" || c.cause === "message_commun") : undefined;
  if (bloque) return { error: bloque.cause === "fenetre" ? "L'enquête est close : l'appel n'est plus à faire." : "Un message commun part déjà pour ce chantier." };
  const commun = await commonMessageBlocker(supabase, d.project_id, d.company_id);
  if (commun) return { error: commun };

  const now = new Date().toISOString();
  const { data: ecrit, error: ecritError } = await supabase
    .from("offer_drafts")
    .update({
      status: "envoye",
      sent_at: now,
      sent_via: "telephone",
      send_error: null,
      outcome: suivi.outcome,
      outcome_updated_at: now,
      next_action_on: suivi.nextAction,
      ...(suivi.note ? { outcome_note: suivi.note } : {}),
    })
    .eq("id", draftId)
    // Toujours une lettre par téléphone au moment d'écrire (une correction du destinataire a pu changer sa façon de partir).
    .eq("channel", "telephone")
    .in("status", ["brouillon", "pret"])
    .is("sent_at", null)
    .select("id");
  if (ecritError) return { error: "Enregistrement impossible : l'appel n'est pas noté. Réessayez." };
  if (!ecrit?.length) return { error: "La lettre a changé entre-temps : rechargez la page." };
  const prochaine = suivi.nextAction ? shortDate(suivi.nextAction, aujourdhui) : null;
  return {
    message: prochaine ? `Appel noté. Prochaine action le ${prochaine}${prochaine.endsWith(".") ? "" : "."}` : "Appel noté : pas intéressé, plus d'action prévue.",
    projectId: d.project_id,
  };
}
