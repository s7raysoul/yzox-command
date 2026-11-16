import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { LigneLettres } from "./vos-lettres";

// Les lectures de la carte « Vos lettres et offres » (lot 4) : lettres_et_offres (les cinq familles et leurs lignes) et
// attestations_a_renouveler (« Aussi à faire »). Une lecture qui échoue rend null : l'écran le dit, il ne fait jamais croire
// qu'il n'y a rien.

type Client = SupabaseClient<Database>;

export type AttestationARenouveler = Database["public"]["Functions"]["attestations_a_renouveler"]["Returns"][number];

/** Les lignes des cinq familles pour les entreprises choisies (null : toutes) ; null si la lecture a échoué. */
export async function lireLettresEtOffres(supabase: Client, entreprises: readonly string[] | null): Promise<LigneLettres[] | null> {
  const { data, error } = await supabase.rpc("lettres_et_offres", entreprises ? { p_companies: [...entreprises] } : {});
  if (error) {
    console.error("Vos lettres et offres : lecture impossible", { code: error.code });
    return null;
  }
  // Les types générés disent toutes les colonnes non nulles : la ligne est relue telle que la base la rend (LigneLettres).
  const lignes = (data ?? []) as unknown as LigneLettres[];
  // La relance d'un devis (« Est-elle partie ? », étape 10) se dit avec le numéro du devis, lu à part (la ligne porte quote_id).
  const devis = [...new Set(lignes.flatMap((l) => (l.partie_sorte === "relance_devis" && l.quote_id ? [l.quote_id] : [])))];
  if (devis.length === 0) return lignes;
  const { data: quotes } = await supabase.from("quotes").select("id, number").in("id", devis);
  const numero = new Map((quotes ?? []).map((q) => [q.id, q.number]));
  return lignes.map((l) => (l.quote_id && numero.has(l.quote_id) ? { ...l, numero_devis: numero.get(l.quote_id) ?? null } : l));
}

/** Les attestations à renouveler (expirées, dans les 30 jours, ou avant la remise d'une offre) ; null si la lecture a échoué. */
export async function lireAttestationsARenouveler(supabase: Client, entreprises: readonly string[] | null): Promise<AttestationARenouveler[] | null> {
  const { data, error } = await supabase.rpc("attestations_a_renouveler", entreprises ? { p_companies: [...entreprises] } : {});
  if (error) {
    console.error("Attestations à renouveler : lecture impossible", { code: error.code });
    return null;
  }
  return data ?? [];
}
