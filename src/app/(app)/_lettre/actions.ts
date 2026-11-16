"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

// « Ouverte dans la messagerie le … » (lot 4, lettre_ouverte_messagerie, migration 20261116110000) : posée quand l'écran de la
// lettre ouvre la messagerie, pour que la lettre passe dans « Est-elle partie ? » de l'accueil si le patron ne répond pas tout
// de suite ; retirée par « Pas encore ». « Oui, elle est partie » la fait sortir de la famille sans qu'il faille la retirer.

/** Les phrases des codes de la base (formes du lot 4). */
function phrase(code: string | undefined, message: string | undefined): string {
  if (code === "42501") return "Ce geste est réservé à l'équipe : reconnectez-vous, puis réessayez.";
  if (code === "P0002") return "Cette lettre ou cette offre n'existe plus : rechargez la page.";
  if (code === "55000" && message) return message;
  return "Enregistrement impossible : réessayez.";
}

export async function marquerOuverteMessagerie(draftId: string, ouverte: boolean): Promise<{ error?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId) || typeof ouverte !== "boolean") return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("lettre_ouverte_messagerie", { p_draft: draftId, p_ouverte: ouverte });
  if (error) return { error: phrase(error.code, error.message) };
  revalidatePath("/");
  return {};
}
