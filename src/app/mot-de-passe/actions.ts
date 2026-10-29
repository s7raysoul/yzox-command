"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { passwordError, passwordUpdateMessage } from "@/team/rules";

export type PasswordState = { error?: string } | null;

/** Nouveau mot de passe de l'utilisateur connecté (premier choix après une invitation, ou changement). */
export async function setPassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const { supabase } = await requireUser();
  const password = String(formData.get("password") ?? "");
  const invalid = passwordError(password, String(formData.get("confirmation") ?? ""));
  if (invalid) return { error: invalid };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: passwordUpdateMessage(error) };
  redirect("/");
}
