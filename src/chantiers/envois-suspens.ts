import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { tranches } from "@/app/(app)/_decisions/reprise-lecture";
import { ENVOI_EN_COURS, etatEnvoi } from "@/offers/texte-envoi";

export type EtatsEnvoi = Record<string, "en_cours" | "non_confirme">;

/**
 * Les chantiers de Contacté dont une offre de l'entreprise montrée (ou de toutes) porte encore la marque d'envoi : « en
 * cours » les cinq premières minutes, « non confirmé » ensuite (le second l'emporte s'il y en a deux). Lu par tranches de 100
 * (une adresse trop longue échouerait) ; une erreur est journalisée, et la liste se montre sans ces avertissements.
 */
export async function lireEnvoisEnSuspens(supabase: SupabaseClient<Database>, projectIds: readonly string[], entreprise: string | null, maintenant = Date.now()): Promise<EtatsEnvoi> {
  const etats: EtatsEnvoi = {};
  for (const tranche of tranches(projectIds)) {
    let q = supabase.from("offer_drafts").select("project_id, status, send_error, sent_at").in("project_id", tranche).eq("status", "envoye").eq("send_error", ENVOI_EN_COURS);
    if (entreprise) q = q.eq("company_id", entreprise);
    const { data, error } = await q;
    if (error) {
      console.error("Chantiers : lecture des envois en suspens impossible", { code: error.code ?? null });
      return {};
    }
    for (const d of data ?? []) {
      const etat = etatEnvoi(d, maintenant);
      if (etat && etats[d.project_id] !== "non_confirme") etats[d.project_id] = etat;
    }
  }
  return etats;
}
