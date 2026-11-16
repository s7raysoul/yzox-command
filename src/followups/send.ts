import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";
import { isEmail } from "@/lib/validation";
import { sendCompanyEmail } from "@/mail/send";
import { signatureBlock } from "@/offers/emails";
import { fillAcceptLink } from "@/quotes/email";
import { followUpAcceptUrl } from "@/quotes/signals";

/** Jours entre une relance envoyée et la prochaine action de son envoi ou de son devis. */
const AFTER_FOLLOWUP_DAYS = 7;

async function readFollowUp(supabase: SupabaseClient<Database>, followUpId: string) {
  const { data } = await supabase
    .from("follow_ups")
    .select(
      "status, subject, body, recipient_email, draft_id, quote_id, offer_drafts(status, channel, sent_via, companies(*)), quotes(sent_at, outcome, replied_at, companies(*))",
    )
    .eq("id", followUpId)
    .maybeSingle();
  return data;
}

/** Refus d'une relance qui ne peut plus partir (déjà partie, écartée, caduque, sans destinataire) ; null sinon. */
function followUpBlocker(followUp: Awaited<ReturnType<typeof readFollowUp>>) {
  // Une relance porte soit sur un envoi d'offre, soit sur un devis sur plans : elle part de la boîte de son entreprise.
  const draft = followUp?.offer_drafts;
  const quote = followUp?.quotes;
  if (!followUp || !(draft?.companies ?? quote?.companies)) return "Relance introuvable.";
  if (followUp.status === "envoye") return "Cette relance a déjà été envoyée.";
  if (followUp.status !== "a_valider") return "Cette relance a été écartée.";
  if (draft && draft.status !== "envoye") return "Le brouillon d'origine a été régénéré : relance caduque.";
  // Une lettre par la poste ou par téléphone, ou postée : aucun e-mail n'est parti, aucune relance par e-mail.
  if (draft && ((draft.channel && draft.channel !== "email") || draft.sent_via === "courrier")) {
    return "Cette lettre est partie par la poste : relancez par courrier ou par téléphone, pas par e-mail.";
  }
  if (quote && (!quote.sent_at || quote.outcome !== "devis" || quote.replied_at)) {
    return "Le devis n'attend plus de réponse du client : relance caduque.";
  }
  if (!isEmail(followUp.recipient_email)) return "Indiquez une adresse de destinataire valide.";
  return null;
}

/**
 * Écritures d'une relance partie : statut « envoyée », puis le suivi reprend une semaine plus tard (colonne de suivi
 * modifiable par l'équipe, devis compris). onlyPending : seulement si elle est encore à valider (envoi noté depuis la
 * messagerie, qu'un second toucher ne note pas deux fois). Renvoie la prochaine action, ou null si rien n'a changé.
 */
async function recordSent(
  supabase: SupabaseClient<Database>,
  followUpId: string,
  followUp: { draft_id: string | null; quote_id: string | null },
  onlyPending: boolean,
) {
  const update = supabase
    .from("follow_ups")
    .update({ status: "envoye", sent_at: new Date().toISOString(), send_error: null })
    .eq("id", followUpId);
  const { data, error } = await (onlyPending ? update.eq("status", "a_valider") : update).select("id");
  if (error || !data?.length) return null;
  const next_action_on = addDays(todayZurich(), AFTER_FOLLOWUP_DAYS);
  if (followUp.draft_id) await supabase.from("offer_drafts").update({ next_action_on }).eq("id", followUp.draft_id);
  else if (followUp.quote_id) await supabase.from("quotes").update({ next_action_on }).eq("id", followUp.quote_id);
  return next_action_on;
}

/** Envoie une relance telle qu'elle est enregistrée, depuis l'adresse de l'entreprise, puis la marque comme envoyée. */
export async function sendFollowUp(
  supabase: SupabaseClient<Database>,
  followUpId: string,
): Promise<{ error?: string; message?: string }> {
  const followUp = await readFollowUp(supabase, followUpId);
  const blocker = followUpBlocker(followUp);
  const company = followUp?.offer_drafts?.companies ?? followUp?.quotes?.companies;
  const to = followUp?.recipient_email;
  if (blocker || !followUp || !company || !to) return { error: blocker ?? "Relance introuvable." };

  // Relance d'un devis : le repère devient le lien de l'espace client, ou disparaît si ce lien ne permet plus d'accepter.
  const body = followUp.quote_id ? fillAcceptLink(followUp.body, await followUpAcceptUrl(followUp.quote_id)) : followUp.body;
  try {
    await sendCompanyEmail(company.id, {
      to,
      subject: followUp.subject,
      text: `${body}\n\n${signatureBlock(company)}`,
    });
  } catch (e) {
    const message = (e as Error).message;
    await supabase.from("follow_ups").update({ send_error: message }).eq("id", followUpId);
    return { error: `Envoi impossible : ${message}` };
  }
  await recordSent(supabase, followUpId, followUp, false);
  return { message: `Relance envoyée à ${to}.` };
}

/**
 * Relance envoyée depuis la messagerie du patron (« Oui, il est parti ») : mêmes refus que sendFollowUp, puis mêmes
 * écritures après l'e-mail (statut, prochaine action).
 */
export async function recordFollowUpSent(
  supabase: SupabaseClient<Database>,
  followUpId: string,
): Promise<{ error?: string; message?: string }> {
  const followUp = await readFollowUp(supabase, followUpId);
  const blocker = followUpBlocker(followUp);
  if (blocker || !followUp) return { error: blocker ?? "Relance introuvable." };
  const nextActionOn = await recordSent(supabase, followUpId, followUp, true);
  if (!nextActionOn) return { error: "Enregistrement impossible : cette relance est peut-être déjà notée comme partie." };
  const day = shortDate(nextActionOn) ?? nextActionOn;
  return { message: `Envoi noté. Prochaine action le ${day}${day.endsWith(".") ? "" : "."}` };
}
