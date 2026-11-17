import { isAuthRetryableFetchError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { connexionApresRefus, ENTETE_ADRESSE } from "@/lib/apres-connexion";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

export const ADMIN_ONLY = "Réservé aux administrateurs.";

// Point d'entrée unique pour lire l'utilisateur côté serveur.
// À appeler dans chaque page et chaque Server Action : le proxy ne fait qu'une vérification optimiste.
// Mis en cache pour la requête : la mise en page et la page partagent le même client et la même vérification.
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const user = await utilisateurOuConnexion(supabase, (await headers()).get(ENTETE_ADRESSE));
  return { supabase, user };
});

/**
 * L'utilisateur vérifié par le serveur de connexion (getUser), sinon la page de connexion marquée, une seule fois : le proxy la
 * laisse s'afficher même quand il croit encore le jeton valable (getClaims lit le jeton sur place), sans quoi la page et le proxy
 * se renverraient l'un à l'autre. Une panne passagère (le serveur n'a pas répondu) n'est pas un refus : « indisponible », la
 * session n'est pas fermée et « Réessayer » ramène à l'adresse demandée. Rien n'est fermé ici, ni sur cet appareil ni ailleurs.
 */
export async function utilisateurOuConnexion(supabase: Pick<SupabaseClient, "auth">, adresse: string | null): Promise<User> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (!user) redirect(connexionApresRefus(isAuthRetryableFetchError(error) ? "indisponible" : "refusee", adresse));
  return user;
}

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
