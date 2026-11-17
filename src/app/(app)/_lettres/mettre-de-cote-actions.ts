"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { ecarterBrouillon, reprendreBrouillon } from "@/offers/brouillon";

// « Ne pas l'envoyer » (lot 8, point 6), depuis le menu ⋯ de la lettre : la lettre seule est mise de côté (ecarterBrouillon,
// comme ignoreDraft d'À valider) ; le chantier reste gardé pour l'entreprise. « Annuler » la reprend (reprendreBrouillon) avec
// le statut qu'elle avait. Jamais une lettre partie, en cours d'envoi ou une offre déposée (refusEcarter).

function revalider(projectId: string | null) {
  if (projectId) revalidatePath(`/chantiers/${projectId}`);
  revalidatePath("/chantiers");
  revalidatePath("/", "layout");
}

export async function nePasEnvoyer(draftId: string): Promise<{ error?: string; message?: string; statutAvant?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const { data: avant } = await supabase.from("offer_drafts").select("status, project_id").eq("id", draftId).maybeSingle();
  const r = await ecarterBrouillon(supabase, draftId);
  if (r?.error) return { error: r.error };
  revalider(avant?.project_id ?? null);
  return { message: "Lettre mise de côté : elle ne part pas. Le chantier reste gardé.", statutAvant: avant?.status ?? "brouillon" };
}

export async function reprendreLettre(draftId: string, statutAvant: string): Promise<{ error?: string; message?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await reprendreBrouillon(supabase, draftId, statutAvant);
  if (r?.error) return { error: r.error };
  const { data } = await supabase.from("offer_drafts").select("project_id").eq("id", draftId).maybeSingle();
  revalider(data?.project_id ?? null);
  return { message: "Lettre reprise." };
}
