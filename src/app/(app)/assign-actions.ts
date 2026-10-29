"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

type AssignState = { error?: string; message?: string } | null;

/** Attribue un brouillon à un membre de l'équipe (null : personne). */
export async function assignDraft(draftId: string, memberId: string | null): Promise<AssignState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(draftId) || (memberId !== null && !UUID_RE.test(memberId))) return { error: "Demande invalide." };
  if (memberId) {
    const { data: member } = await supabase.from("profiles").select("id").eq("id", memberId).maybeSingle();
    if (!member) return { error: "Membre introuvable." };
  }
  const { data: draft, error } = await supabase
    .from("offer_drafts")
    .update({ assigned_to: memberId })
    .eq("id", draftId)
    .select("project_id, company_id")
    .maybeSingle();
  if (error || !draft) return { error: "Attribution impossible." };
  revalidatePath("/a-valider");
  revalidatePath(`/projets/${draft.project_id}/offre/${draft.company_id}`);
  return { message: "Attribué." };
}
