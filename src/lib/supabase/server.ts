import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";
import { fetchParLaFile, fileDuServeur } from "./file-lectures";

// Client de l'utilisateur (pages, actions, routes) : ses appels de fonctions de la base (lectures lourdes : chantiers_page,
// chantiers_chiffres, tour_du_jour…) passent un par un, par la file du serveur (src/lib/supabase/file-lectures.ts) ; les
// lectures de tables, la connexion et les fichiers passent sans attendre. Le client de service (admin.ts : collecte du matin,
// récapitulatif, alertes) n'a pas le délai de 8 secondes du rôle de l'utilisateur et ne tourne pas dans les pages : il reste
// hors de la file.
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      global: { fetch: fetchParLaFile(fileDuServeur()) },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Appelé depuis un Server Component : le proxy rafraîchit déjà la session.
          }
        },
      },
    },
  );
}
