"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { mettreAuCourrier, retirerDuCourrier } from "@/offers/courrier";

// Les lettres par entreprise qui partent par la poste (src/offers/courrier.ts) : entrer dans « Courrier à poster » et en sortir.
// « Oui, postées » est dans markLettersPosted (projets/[id]/contact/actions.ts), commun aux deux sortes de lettres.

function revalider(projectId?: string) {
  for (const path of ["/tri/courrier", "/a-valider", "/", "/chantiers"]) revalidatePath(path);
  if (projectId) for (const path of [`/chantiers/${projectId}`, `/projets/${projectId}`]) revalidatePath(path);
}

/** « Mettre au courrier à poster » (À valider, page de la lettre). */
export async function mettreLettreAuCourrier(draftId: string): Promise<{ error?: string; message?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await mettreAuCourrier(supabase, draftId);
  revalider(r.projectId);
  return { error: r.error, message: r.message };
}

/** « Retirer du courrier » d'une lettre par entreprise. */
export async function retirerLettreDuCourrier(draftId: string): Promise<{ error?: string; message?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await retirerDuCourrier(supabase, draftId);
  revalider(r.projectId);
  return { error: r.error, message: r.message };
}
