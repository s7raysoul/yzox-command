import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { sendCompanyEmail } from "@/mail/send";
import type { OfferContent, OfferKind } from "./draft";
import { outgoingEmail } from "./emails";

/** Envoie un brouillon tel qu'il est enregistré, depuis l'adresse de l'entreprise, puis le marque comme envoyé. */
export async function sendSavedDraft(
  supabase: SupabaseClient<Database>,
  draftId: string,
): Promise<{ error?: string; message?: string }> {
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("kind, content, recipient_email, company_id, outcome, projects(*), companies(*)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft?.projects || !draft.companies) return { error: "Brouillon introuvable." };
  if (!draft.recipient_email) return { error: "Indiquez l'adresse du destinataire." };

  const email = outgoingEmail(draft.kind as OfferKind, draft.content as unknown as OfferContent, draft.projects, draft.companies);
  if (!email) return { error: "Aucune question à envoyer." };
  try {
    await sendCompanyEmail(draft.company_id, { to: draft.recipient_email, ...email });
  } catch (e) {
    const message = (e as Error).message;
    await supabase.from("offer_drafts").update({ send_error: message }).eq("id", draftId);
    return { error: `Envoi impossible : ${message}` };
  }
  const now = new Date().toISOString();
  await supabase
    .from("offer_drafts")
    .update({
      status: "envoye",
      sent_at: now,
      send_error: null,
      // Le suivi commercial démarre « en attente » (sans écraser un suivi déjà saisi).
      ...(draft.outcome ? {} : { outcome: "en_attente", outcome_updated_at: now }),
    })
    .eq("id", draftId);
  return { message: `Envoyé à ${draft.recipient_email}.` };
}
