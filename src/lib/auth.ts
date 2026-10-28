import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Point d'entrée unique pour lire l'utilisateur côté serveur.
// À appeler dans chaque page et chaque Server Action : le proxy ne fait qu'une vérification optimiste.
export async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }
  return { supabase, user };
}
