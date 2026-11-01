import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

export const ADMIN_ONLY = "Réservé aux administrateurs.";

// Point d'entrée unique pour lire l'utilisateur côté serveur.
// À appeler dans chaque page et chaque Server Action : le proxy ne fait qu'une vérification optimiste.
// Mis en cache pour la requête : la mise en page et la page partagent le même client et la même vérification.
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }
  return { supabase, user };
});

/** Profil de l'équipe (nom affiché et rôle) ; null pour un compte sans profil. Lu une fois par requête. */
export const getProfile = cache(async (supabase: SupabaseClient<Database>, userId: string) => {
  const { data } = await supabase.from("profiles").select("id, full_name, role").eq("id", userId).maybeSingle();
  return data;
});

/** Contrôle des actions réservées aux administrateurs : elles renvoient ADMIN_ONLY sinon. */
export async function isAdmin(supabase: SupabaseClient<Database>, userId: string) {
  return (await getProfile(supabase, userId))?.role === "admin";
}

/** Pages réservées aux administrateurs : les autres membres retournent au tableau de bord. */
export async function requireAdmin() {
  const { supabase, user } = await requireUser();
  const profile = await getProfile(supabase, user.id);
  if (profile?.role !== "admin") {
    redirect("/");
  }
  return { supabase, user, profile };
}
