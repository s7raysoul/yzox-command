import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { isEmail } from "@/lib/validation";
import { sendCompanyEmail } from "@/mail/send";
import { signatureBlock } from "@/offers/emails";

/** Envoie une relance telle qu'elle est enregistrée, depuis l'adresse de l'entreprise, puis la marque comme envoyée. */
export async function sendFollowUp(
  supabase: SupabaseClient<Database>,
  followUpId: string,
): Promise<{ error?: string; message?: string }> {
  const { data: followUp } = await supabase
    .from("follow_ups")
    .select("status, subject, body, recipient_email, offer_drafts(status, company_id, companies(*))")
    .eq("id", followUpId)
    .maybeSingle();
  const draft = followUp?.offer_drafts;
  if (!followUp || !draft?.companies) return { error: "Relance introuvable." };
  if (followUp.status === "envoye") return { error: "Cette relance a déjà été envoyée." };
  if (followUp.status !== "a_valider") return { error: "Cette relance a été écartée." };
  if (draft.status !== "envoye") return { error: "Le brouillon d'origine a été régénéré : relance caduque." };
  if (!isEmail(followUp.recipient_email)) return { error: "Indiquez une adresse de destinataire valide." };

  try {
    await sendCompanyEmail(draft.company_id, {
      to: followUp.recipient_email,
      subject: followUp.subject,
      text: `${followUp.body}\n\n${signatureBlock(draft.companies)}`,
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
  return { message: `Relance envoyée à ${followUp.recipient_email}.` };
}
