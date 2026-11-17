"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import type { AvantSigne } from "@/offers/signe";
import { annulerSigneSur, noterSigneSur } from "@/offers/signe-serveur";

// « C'est signé » dans « Sa réponse » d'une lettre partie (lot 8, point 7) : la lettre gagnée, avec son montant facultatif ; le
// chantier passe à « Signé » pour l'entreprise (le rail lit offer_drafts.outcome) et compte dans les statistiques, sans devis.
// Même écriture que le suivi (updateOutcome : outcome, outcome_amount, outcome_updated_at, jalons), sans sa redirection vers
// l'ancien écran « Affaire gagnée ». « Annuler » (annulerSigne) remet ce qu'il y avait, seulement si elle est toujours signée.

function revalider(projectId: string) {
  revalidatePath(`/chantiers/${projectId}`);
  revalidatePath("/chantiers");
  revalidatePath("/statistiques");
  revalidatePath("/", "layout");
}

export async function noterSigne(draftId: string, montantTexte: string): Promise<{ error?: string; message?: string; avant?: AvantSigne }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await noterSigneSur(supabase, draftId, typeof montantTexte === "string" ? montantTexte : "");
  if (r.projectId) revalider(r.projectId);
  return { ...(r.error ? { error: r.error } : {}), ...(r.message ? { message: r.message } : {}), ...(r.avant ? { avant: r.avant } : {}) };
}

/** « Annuler » : rend aussi le message (« Signature annulée. », et ce qui ne revient pas : la deuxième lettre annulée). */
export async function annulerSigne(draftId: string, avantBrut: unknown): Promise<{ error?: string; message?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await annulerSigneSur(supabase, draftId, avantBrut);
  if (r.projectId) revalider(r.projectId);
  return r.error ? { error: r.error } : { message: r.message };
}
