import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/lib/database.types";
import { fetchParLaFile, fileDuServeur } from "./file-lectures";

// Client de l'utilisateur (pages, actions, routes) : ses appels de fonctions de la base (lectures lourdes : chantiers_page,
// chantiers_chiffres, tour_du_jour…) passent un par un, par la file du serveur (src/lib/supabase/file-lectures.ts) ; les
// lectures de tables, la connexion et les fichiers passent sans attendre. Le client de service (admin.ts : collecte du matin,
// récapitulatif, alertes, et quelques pages) passe par la même file depuis le 19.11.2026 : il est coupé à 8 secondes lui
// aussi, et ses lectures lancées ensemble à la fin de la collecte faisaient tomber la base.
// « next/… » n'est chargé qu'au moment de s'en servir, jamais en tête de fichier : ce module est aussi chargé par les tâches de
// fond de Netlify (netlify/functions, hors de Next), qui ne démarrent pas si un module de Next est importé au chargement
// (panne du 19.11.2026 ; src/jobs/fonctions-sans-next.test.ts le vérifie).
export async function createClient() {
  const { cookies } = await import("next/headers");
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
