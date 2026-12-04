// Relancer la recherche des coordonnées d'une fiche (lot « recherche-par-nom », troisième passe) sans risquer de la payer deux
// fois : une tâche restée « en file » pour cette fiche (son déclenchement a échoué, la fiche a dit « La recherche ne répond
// pas ») pourrait partir plus tard, après la nouvelle. Choix : la fermer au moment de la relance, d'une seule écriture
// conditionnelle (status = « queued ») ; la prise d'une tâche exige ce même statut (prendreLaTache, src/jobs/run.ts), donc une
// tâche fermée ne part plus jamais, et rien ne change dans le code des tâches. Sans Next (essai : relance.test.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export const ABANDONNEE = "Abandonnée : une nouvelle recherche a été demandée pour cette fiche.";

/** Ferme les recherches encore « en file » de cette fiche (clé de service). Rend leur nombre ; une erreur n'empêche rien. */
export async function fermerLesRecherchesEnFile(admin: SupabaseClient<Database>, architectId: string): Promise<number> {
  const { data, error } = await admin
    .from("jobs")
    .update({ status: "error", error: ABANDONNEE, finished_at: new Date().toISOString() })
    .eq("type", "architects")
    .eq("status", "queued")
    .eq("payload->>architectId", architectId)
    .select("id");
  return error ? 0 : (data ?? []).length;
}
