import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import { FOLLOWUP_DAYS } from "@/followups/config";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { sendCompanyEmail } from "@/mail/send";
import type { OfferContent, OfferKind } from "./draft";
import { outgoingEmail } from "./emails";

/**
 * Refus d'un envoi individuel quand un message commun encore à envoyer (en préparation, prêt, au courrier ou en échec)
 * couvre déjà cette entreprise sur ce chantier : l'architecte ne reçoit qu'un seul message. null : rien ne s'y oppose.
 */
export async function commonMessageBlocker(supabase: SupabaseClient<Database>, projectId: string, companyId: string) {
  const { data, error } = await supabase
    .from("project_contacts")
    .select("id")
    .eq("project_id", projectId)
    .in("status", ["preparation", "pret", "a_imprimer", "erreur"])
    .contains("company_ids", [companyId])
    .limit(1);
  if (error) return "Vérification du message commun impossible : réessayez.";
  return data.length > 0 ? "Un message commun est prévu pour ce chantier : envoyez-le depuis le Tri ou À valider." : null;
}

/** Envoie un brouillon tel qu'il est enregistré, depuis l'adresse de l'entreprise, puis le marque comme envoyé. */
export async function sendSavedDraft(
  supabase: SupabaseClient<Database>,
  draftId: string,
): Promise<{ error?: string; message?: string }> {
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("kind, content, recipient_email, project_id, company_id, outcome, next_action_on, projects(*), companies(*)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft?.projects || !draft.companies) return { error: "Brouillon introuvable." };
  const blocker = await commonMessageBlocker(supabase, draft.project_id, draft.company_id);
  if (blocker) return { error: blocker };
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
      // Tout envoi pose sa prochaine action : le jour où une relance devient utile, sauf date déjà prévue.
      ...(draft.next_action_on ? {} : { next_action_on: addDays(todayZurich(), FOLLOWUP_DAYS) }),
    })
    .eq("id", draftId);
  return { message: `Envoyé à ${draft.recipient_email}.` };
}
