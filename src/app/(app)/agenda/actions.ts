"use server";

import { revalidatePath } from "next/cache";
import { regenerateCalendarToken } from "@/agenda/token";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

type FormState = { error?: string; message?: string } | null;

/** Nouveau lien d'abonnement : l'ancien cesse de fonctionner dans tous les calendriers abonnés. Réservé aux administrateurs. */
export async function regenerateCalendarLink(): Promise<FormState> {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  try {
    await regenerateCalendarToken(createAdminClient());
  } catch {
    return { error: "Le lien n'a pas pu être régénéré. Réessayez." };
  }
  revalidatePath("/agenda");
  return { message: "Nouveau lien créé. L'ancien lien ne fonctionne plus : abonnez à nouveau vos calendriers." };
}
