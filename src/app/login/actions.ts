"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PARAM_VERS, versSur } from "@/lib/apres-connexion";

export type LoginState = { error?: string; email?: string };

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Indiquez votre e-mail et votre mot de passe.", email };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return { error: "E-mail ou mot de passe incorrect.", email };
  }
  // Là où l'on allait (le champ caché de la page de connexion), trié de nouveau ici : jamais une adresse reçue telle quelle.
  redirect(versSur(formData.get(PARAM_VERS)));
}

export async function signOut() {
  const supabase = await createClient();
  // Cet appareil seulement : se déconnecter au bureau ne déconnecte ni le téléphone ni les autres sessions du compte.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
