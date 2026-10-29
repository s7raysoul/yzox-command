"use server";

import { revalidatePath } from "next/cache";
import { regenerateCalendarToken } from "@/agenda/token";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

type FormState = { error?: string; message?: string } | null;

/** Nouveau lien d'abonnement : l'ancien cesse de fonctionner dans tous les calendriers abonnés. */
export async function regenerateCalendarLink(): Promise<FormState> {
  await requireUser();
  try {
    await regenerateCalendarToken(createAdminClient());
  } catch {
    return { error: "Le lien n'a pas pu être régénéré. Réessayez." };
  }
  revalidatePath("/agenda");
  return { message: "Nouveau lien créé. L'ancien lien ne fonctionne plus : abonnez à nouveau vos calendriers." };
}
