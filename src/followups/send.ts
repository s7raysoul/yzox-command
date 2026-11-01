import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { isEmail } from "@/lib/validation";
import { sendCompanyEmail } from "@/mail/send";
import { signatureBlock } from "@/offers/emails";
import { fillAcceptLink } from "@/quotes/email";
import { followUpAcceptUrl } from "@/quotes/signals";

/** Jours entre une relance envoyée et la prochaine action de son envoi ou de son devis. */
const AFTER_FOLLOWUP_DAYS = 7;

/** Envoie une relance telle qu'elle est enregistrée, depuis l'adresse de l'entreprise, puis la marque comme envoyée. */
export async function sendFollowUp(
  supabase: SupabaseClient<Database>,
  followUpId: string,
): Promise<{ error?: string; message?: string }> {
  const { data: followUp } = await supabase
    .from("follow_ups")
    .select(
      "status, subject, body, recipient_email, draft_id, quote_id, offer_drafts(status, companies(*)), quotes(sent_at, outcome, replied_at, companies(*))",
    )
    .eq("id", followUpId)
    .maybeSingle();
  // Une relance porte soit sur un envoi d'offre, soit sur un devis sur plans : elle part de la boîte de son entreprise.
  const draft = followUp?.offer_drafts;
  const quote = followUp?.quotes;
  const company = draft?.companies ?? quote?.companies;
  if (!followUp || !company) return { error: "Relance introuvable." };
  if (followUp.status === "envoye") return { error: "Cette relance a déjà été envoyée." };
  if (followUp.status !== "a_valider") return { error: "Cette relance a été écartée." };
  if (draft && draft.status !== "envoye") return { error: "Le brouillon d'origine a été régénéré : relance caduque." };
  if (quote && (!quote.sent_at || quote.outcome !== "devis" || quote.replied_at)) {
    return { error: "Le devis n'attend plus de réponse du client : relance caduque." };
  }
  if (!isEmail(followUp.recipient_email)) return { error: "Indiquez une adresse de destinataire valide." };

  // Relance d'un devis : le repère devient le lien de l'espace client, ou disparaît si ce lien ne permet plus d'accepter.
  const body = followUp.quote_id ? fillAcceptLink(followUp.body, await followUpAcceptUrl(followUp.quote_id)) : followUp.body;
  try {
    await sendCompanyEmail(company.id, {
      to: followUp.recipient_email,
      subject: followUp.subject,
      text: `${body}\n\n${signatureBlock(company)}`,
    });
  } catch (e) {
    const message = (e as Error).message;
    await supabase.from("follow_ups").update({ send_error: message }).eq("id", followUpId);
    return { error: `Envoi impossible : ${message}` };
  }
  await supabase
    .from("follow_ups")
    .update({ status: "envoye", sent_at: new Date().toISOString(), send_error: null })
    .eq("id", followUpId);
  // La relance partie, le suivi reprend une semaine plus tard (colonne de suivi modifiable par l'équipe, devis compris).
  const next_action_on = addDays(todayZurich(), AFTER_FOLLOWUP_DAYS);
  if (followUp.draft_id) await supabase.from("offer_drafts").update({ next_action_on }).eq("id", followUp.draft_id);
  else if (followUp.quote_id) await supabase.from("quotes").update({ next_action_on }).eq("id", followUp.quote_id);
  return { message: `Relance envoyée à ${followUp.recipient_email}.` };
}
