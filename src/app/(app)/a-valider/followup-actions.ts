"use server";

import { revalidatePath } from "next/cache";
import { sendFollowUp } from "@/followups/send";
import { requireUser } from "@/lib/auth";
import { isEmail } from "@/lib/validation";

export type FollowUpState = { error?: string; message?: string } | null;

/** Enregistre la relance relue ; avec intent=send, l'envoie ensuite depuis l'adresse de l'entreprise. */
export async function saveFollowUp(followUpId: string, _prev: FollowUpState, formData: FormData): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  const recipient = String(formData.get("recipient_email") ?? "").trim() || null;
  if (recipient && !isEmail(recipient)) return { error: "L'adresse du destinataire n'est pas valide." };
  const subject = String(formData.get("subject") ?? "").trim();
  if (!subject) return { error: "Indiquez l'objet de la relance." };
  if (subject.length > 300) return { error: "L'objet est trop long (300 caractères au maximum)." };
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return { error: "Le texte de la relance est vide." };
  if (body.length > 10000) return { error: "Le texte est trop long (10 000 caractères au maximum)." };

  const { data: followUp } = await supabase.from("follow_ups").select("status").eq("id", followUpId).maybeSingle();
  if (!followUp) return { error: "Relance introuvable." };
  if (followUp.status !== "a_valider") return { error: "Cette relance n'est plus à valider." };
  const { error } = await supabase
    .from("follow_ups")
    .update({ subject, body, recipient_email: recipient })
    .eq("id", followUpId);
  if (error) return { error: "Enregistrement impossible." };
  revalidatePath("/a-valider");
  if (formData.get("intent") !== "send") return { message: "Enregistré." };

  // Envoi, uniquement sur action explicite de l'utilisateur (bouton « Valider et envoyer »).
  const result = await sendFollowUp(supabase, followUpId);
  revalidatePath("/a-valider");
  return result;
}

/** Écarte une relance : elle quitte la liste sans être envoyée. */
export async function ignoreFollowUp(followUpId: string): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  const { error } = await supabase
    .from("follow_ups")
    .update({ status: "ignore" })
    .eq("id", followUpId)
    .eq("status", "a_valider");
  revalidatePath("/a-valider");
  return error ? { error: "Impossible d'écarter cette relance." } : { message: "Écartée." };
}

/** « Valider et envoyer » directement depuis la liste, sans ouvrir la relance. */
export async function sendFollowUpAction(followUpId: string): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  const result = await sendFollowUp(supabase, followUpId);
  revalidatePath("/a-valider");
  return result;
}
