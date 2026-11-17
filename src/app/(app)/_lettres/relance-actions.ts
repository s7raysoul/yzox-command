"use server";

import { revalidatePath } from "next/cache";
import { confirmFollowUpSent, recordFollowUpSent, sendFollowUp } from "@/followups/send";
import { ecarterUneRelance } from "@/followups/ecarter";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { UUID_RE, isEmail } from "@/lib/validation";

export type FollowUpState = { error?: string; message?: string } | null;

/** À valider, et la pastille « À valider » de toutes les pages (« / » en mise en page). */
function revalidateFollowUps() {
  revalidatePath("/a-valider");
  revalidatePath("/", "layout");
}

/** Enregistre la relance relue ; avec intent=send, l'envoie ensuite depuis l'adresse de l'entreprise. */
export async function saveFollowUp(followUpId: string, _prev: FollowUpState, formData: FormData): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(followUpId)) return { error: "Relance introuvable." };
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
  revalidateFollowUps();
  if (formData.get("intent") !== "send") return { message: "Enregistré." };

  // Envoi, uniquement sur action explicite de l'utilisateur (bouton « Valider et envoyer ») ; jamais avec un crochet resté
  // (sendFollowUp le refuse, sur le texte qu'il vient de lire).
  const result = await sendFollowUp(supabase, followUpId);
  revalidateFollowUps();
  return result;
}

/** Écarte une relance : elle quitte la liste sans être envoyée. */
export async function ignoreFollowUp(followUpId: string): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(followUpId)) return { error: "Relance introuvable." };
  // La date de relance arrivée de sa lettre est effacée avec (sinon « à relancer » pour rien) : ecarterUneRelance.
  const r = await ecarterUneRelance(supabase, followUpId, todayZurich());
  revalidateFollowUps();
  return r;
}

/** « Valider et envoyer » directement depuis la liste, sans ouvrir la relance. */
export async function sendFollowUpAction(followUpId: string): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(followUpId)) return { error: "Relance introuvable." };
  const result = await sendFollowUp(supabase, followUpId);
  revalidateFollowUps();
  return result;
}

/** « Oui, il est parti » (retour de la messagerie) : la relance est notée envoyée, et le suivi reprend une semaine plus tard. */
export async function markFollowUpSent(followUpId: string): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(followUpId)) return { error: "Relance introuvable." };
  const result = await recordFollowUpSent(supabase, followUpId);
  revalidateFollowUps();
  revalidatePath("/suivi");
  return result;
}

/** « Oui, elle est partie » pour une relance dont l'envoi n'a jamais été confirmé (la copie est dans la boîte). */
export async function confirmFollowUpAction(followUpId: string): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(followUpId)) return { error: "Relance introuvable." };
  const result = await confirmFollowUpSent(supabase, followUpId);
  revalidateFollowUps();
  revalidatePath("/suivi");
  return result;
}

/** « Renvoyer » une relance dont l'envoi n'a jamais été confirmé (sur un geste confirmé : le destinataire peut la recevoir deux fois). */
export async function resendFollowUpAction(followUpId: string): Promise<FollowUpState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(followUpId)) return { error: "Relance introuvable." };
  const result = await sendFollowUp(supabase, followUpId, { renvoi: true });
  revalidateFollowUps();
  return result;
}
