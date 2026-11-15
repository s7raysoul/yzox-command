import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { tranches } from "@/app/(app)/_decisions/reprise-lecture";
import { ENVOI_EN_COURS, etatEnvoi } from "@/offers/texte-envoi";

export type EtatsEnvoi = Record<string, "en_cours" | "non_confirme">;

/** Par chantier (liste Contacté) et par « chantier:entreprise » (fenêtre « Changer »). */
export type EnvoisEnSuspens = { parChantier: EtatsEnvoi; parEntreprise: EtatsEnvoi };

/**
 * Les offres qui portent encore la marque d'envoi : « en cours » les cinq premières minutes, « non confirmé » ensuite. Par
 * chantier (liste Contacté : seulement l'entreprise montrée, ou toutes ; « non confirmé » l'emporte) et par
 * « chantier:entreprise » (fenêtre « Changer »). Lu par tranches de 100
 * (une adresse trop longue échouerait) ; une erreur est journalisée, et la liste se montre sans ces avertissements.
 */
export async function lireEnvoisEnSuspens(supabase: SupabaseClient<Database>, projectIds: readonly string[], entreprise: string | null, maintenant = Date.now()): Promise<EnvoisEnSuspens> {
  const etats: EtatsEnvoi = {};
  const parEntreprise: EtatsEnvoi = {};
  for (const tranche of tranches(projectIds)) {
    const q = supabase.from("offer_drafts").select("project_id, company_id, status, send_error, sent_at").in("project_id", tranche).eq("status", "envoye").eq("send_error", ENVOI_EN_COURS);
    const { data, error } = await q;
    if (error) {
      console.error("Chantiers : lecture des envois en suspens impossible", { code: error.code ?? null });
      return { parChantier: {}, parEntreprise: {} };
    }
    for (const d of data ?? []) {
      const etat = etatEnvoi(d, maintenant);
      // La liste Contacté ne parle que de l'entreprise montrée ; « Changer » les connaît toutes.
      if (etat && (!entreprise || d.company_id === entreprise) && etats[d.project_id] !== "non_confirme") etats[d.project_id] = etat;
      if (etat) parEntreprise[`${d.project_id}:${d.company_id}`] = etat;
    }
  }
  return { parChantier: etats, parEntreprise };
}
