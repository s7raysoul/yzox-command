import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { fetchAvecUneReprise } from "./base-occupee-reprise";
import { fetchParLaFile, fileDuServeur } from "./file-lectures";

// Clé secrète : contourne la RLS. Réservé aux collecteurs, jamais côté navigateur.
//
// Ses appels de fonctions de la base (/rest/v1/rpc/…) passent par la même file que ceux du client de l'utilisateur
// (src/lib/supabase/file-lectures.ts, une file par processus) : dans une tâche de fond comme dans le serveur de Next, jamais
// deux lectures lourdes en même temps, qu'elles viennent de la clé de service ou d'une session. Rafale du 19.11.2026 : à la
// fin de la collecte, l'alerte du matin lançait ensemble day_counts, day_gestures, day_stakes et chantiers_chiffres (puis
// chantiers_page) ; la base de production, la plus petite, s'y effondre, et la clé de service est coupée à 8 secondes comme
// le rôle de l'utilisateur. Les lectures de tables, les écritures dans les tables, la connexion et les fichiers ne passent
// pas par la file.
export function createAdminClient() {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
    // Dans une tâche de fond, une lecture refusée par la file commune (YZ503) est relancée une fois, et reprend son tour dans
    // la file du processus (base-occupee-reprise.ts) ; ailleurs, rien ne change.
    global: { fetch: fetchAvecUneReprise(fetchParLaFile(fileDuServeur())) },
  });
}
