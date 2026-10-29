"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { OUTCOME_CODES, nextMilestones, parseChf, type OutcomeState } from "@/offers/outcomes";

/** Enregistre la suite donnée à un envoi : résultat, montant, note et prochaine action. */
export async function updateOutcome(draftId: string, _prev: OutcomeState, formData: FormData): Promise<OutcomeState> {
  const { supabase } = await requireUser();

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
    .update({
      outcome,
      outcome_amount: amount,
      outcome_note: note || null,
      next_action_on: nextAction || null,
      outcome_updated_at: now,
      ...nextMilestones(draft, outcome, now),
    })
    .eq("id", draftId);
  if (error) return { error: "Enregistrement impossible." };
  revalidatePath("/suivi");
  revalidatePath("/statistiques");
  revalidatePath("/");
  return { message: "Enregistré." };
}

/** Date AAAA-MM-JJ qui existe vraiment (pas de 31 février). */
function isIsoDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
