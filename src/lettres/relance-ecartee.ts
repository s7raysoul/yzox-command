import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { decisionPour, type LigneTri } from "@/triage/decisions-lues";

// Plus de relance sur un chantier écarté pour l'entreprise (20261117460000) : la base retire les relances proposées à l'écart
// et refuse d'en écrire une (« Ce chantier est écarté : il n'y a plus de relance à prévoir. »). Une relance proposée avant
// cette règle peut rester « à valider » : les écrans de la lettre et de l'offre ne la proposent pas.

/** true quand le Tri a écarté le chantier pour cette entreprise (sa ligne, sinon celle du chantier ; gardé pour d'autres ne compte pas, comme tri_decision_de). */
export function ecarteParLeTri(lignes: readonly LigneTri[], companyId: string): boolean {
  return decisionPour(lignes, companyId)?.decision === "ecarter";
}

/** La même règle, lue dans project_company_triage. Lecture manquée : false (l'écran reste comme avant). */
export async function ecartePourLEntreprise(supabase: SupabaseClient<Database>, projectId: string, companyId: string): Promise<boolean> {
  const { data, error } = await supabase.from("project_company_triage").select("project_id, company_id, decision, cochees").eq("project_id", projectId);
  if (error) return false;
  return ecarteParLeTri((data ?? []) as LigneTri[], companyId);
}
