import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Lire les décisions du Tri entreprise par entreprise (project_company_triage, module pur sauf lireLignesTri). Mêmes règles
// que la base (chantiers_rail, tri_resumer) : la ligne d'une entreprise, sinon la ligne « pour tout le chantier » (ancien Tri,
// reprise), qui vaut pour chaque entreprise sans ligne à elle ; gardé pour tout le chantier avec des entreprises cochées : les
// autres ne sont pas retenues.

export type LigneTri = {
  project_id: string;
  company_id: string | null;
  decision: string;
  cochees: string[];
  reason?: string | null;
  note?: string | null;
  snooze_until?: string | null;
  snooze_until_permit?: boolean;
  liasse?: string | null;
  geste?: string;
  origine?: string;
  decided_at?: string;
  decided_by?: string | null;
};

/** Ce qui vaut pour une entreprise sur un chantier : sa décision (« non_retenue » : gardé pour d'autres), ou null. */
export function decisionPour(lignes: readonly LigneTri[], companyId: string): { decision: string; ligne: LigneTri } | null {
  const sienne = lignes.find((l) => l.company_id === companyId);
  if (sienne) return { decision: sienne.decision, ligne: sienne };
  const chantier = lignes.find((l) => l.company_id === null);
  if (!chantier) return null;
  if (chantier.decision === "garder" && chantier.cochees.length > 0 && !chantier.cochees.includes(companyId)) return { decision: "non_retenue", ligne: chantier };
  return { decision: chantier.decision, ligne: chantier };
}

/** Lignes de décisions de ces chantiers (client de l'utilisateur ou de service), par tranches de 100 identifiants. */
export async function lireLignesTri(supabase: SupabaseClient<Database>, projectIds: readonly string[], colonnes = "project_id, company_id, decision, cochees"): Promise<LigneTri[]> {
  const ids = [...new Set(projectIds)];
  const lignes: LigneTri[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from("project_company_triage").select(colonnes).in("project_id", ids.slice(i, i + 100));
    if (error) throw new Error(`Lecture des décisions du Tri impossible : ${error.message}`);
    lignes.push(...((data ?? []) as unknown as LigneTri[]));
  }
  return lignes;
}

/** Regroupe des lignes par chantier. */
export function parChantier(lignes: readonly LigneTri[]): Map<string, LigneTri[]> {
  const m = new Map<string, LigneTri[]>();
  for (const l of lignes) m.set(l.project_id, [...(m.get(l.project_id) ?? []), l]);
  return m;
}

