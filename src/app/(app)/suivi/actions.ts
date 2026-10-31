"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE, isIsoDay } from "@/lib/validation";
import { OUTCOME_CODES, nextMilestones, nextQuoteMilestones, parseChf, type OutcomeState } from "@/offers/outcomes";

type OutcomeFields = { outcome: string; outcome_amount: number | null; outcome_note: string | null; next_action_on: string | null };

/** Champs du formulaire de suivi, contrôlés ; le même formulaire sert aux envois d'offres et aux devis sur plans. */
function readOutcomeForm(formData: FormData): { error: string } | { fields: OutcomeFields } {
  const outcome = String(formData.get("outcome") ?? "");
  if (!OUTCOME_CODES.includes(outcome)) return { error: "Choisissez un résultat." };
  const amount = parseChf(String(formData.get("outcome_amount") ?? ""));
  if (amount !== null && (Number.isNaN(amount) || amount < 0)) {
    return { error: "Montant invalide : indiquez un nombre en CHF, par exemple 12'500." };
  }
  const note = String(formData.get("outcome_note") ?? "").trim();
  if (note.length > 2000) return { error: "La note est trop longue (2000 caractères au maximum)." };
  const nextAction = String(formData.get("next_action_on") ?? "").trim();
  if (nextAction && !isIsoDay(nextAction)) return { error: "Date de la prochaine action invalide." };
  return { fields: { outcome, outcome_amount: amount, outcome_note: note || null, next_action_on: nextAction || null } };
}

/** Enregistre la suite donnée à un envoi : résultat, montant, note et prochaine action. */
export async function updateOutcome(draftId: string, _prev: OutcomeState, formData: FormData): Promise<OutcomeState> {
  const { supabase } = await requireUser();

  const form = readOutcomeForm(formData);
  if ("error" in form) return { error: form.error };

  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("status, replied_at, quoted_at")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Envoi introuvable." };
  if (draft.status !== "envoye") return { error: "Seuls les envois peuvent être suivis." };

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("offer_drafts")
    .update({ ...form.fields, outcome_updated_at: now, ...nextMilestones(draft, form.fields.outcome, now) })
    .eq("id", draftId);
  if (error) return { error: "Enregistrement impossible." };
  revalidatePath("/suivi");
  revalidatePath("/statistiques");
  revalidatePath("/");
  return { message: "Enregistré." };
}

/** Même suivi pour un devis sur plans envoyé au client (colonnes de suivi modifiables par l'équipe). */
export async function updateQuoteOutcome(quoteId: string, _prev: OutcomeState, formData: FormData): Promise<OutcomeState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };

  const form = readOutcomeForm(formData);
  if ("error" in form) return { error: form.error };

  const { data: quote } = await supabase
    .from("quotes")
    .select("company_id, sent_at, replied_at, quoted_at")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  if (!quote.sent_at) return { error: "Seuls les devis envoyés au client peuvent être suivis." };

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("quotes")
    .update({ ...form.fields, outcome_updated_at: now, ...nextQuoteMilestones(quote, form.fields.outcome, now) })
    .eq("id", quoteId);
  if (error) return { error: "Enregistrement impossible." };
  revalidatePath("/suivi");
  revalidatePath("/statistiques");
  revalidatePath("/");
  revalidatePath(`/entreprises/${quote.company_id}/devis/${quoteId}`);
  return { message: "Enregistré." };
}
