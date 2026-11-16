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

/**
 * Les entreprises pour qui le chantier est gardé : celles qui ont une ligne « garder », et les cochées d'une ligne « garder »
 * pour tout le chantier qui n'ont pas de ligne à elles. toutes : gardé pour tout le chantier sans entreprise cochée (ancien
 * Tri : toutes les pertinentes, sans ligne à elles).
 */
export function gardePour(lignes: readonly LigneTri[]): { ids: string[]; toutes: boolean } {
  const ids = new Set(lignes.filter((l) => l.company_id !== null && l.decision === "garder").map((l) => l.company_id!));
  const propres = new Set(lignes.filter((l) => l.company_id !== null).map((l) => l.company_id!));
  const chantier = lignes.find((l) => l.company_id === null && l.decision === "garder");
  for (const id of chantier?.cochees ?? []) if (!propres.has(id)) ids.add(id);
  return { ids: [...ids], toutes: Boolean(chantier && chantier.cochees.length === 0) };
}

/** Le chantier est-il gardé pour au moins une entreprise ? */
export function estGarde(lignes: readonly LigneTri[]): boolean {
  const g = gardePour(lignes);
  return g.toutes || g.ids.length > 0;
}

/**
 * Écarté (ou reporté) pour tout le monde : aucune entreprise ne le garde et aucune n'a encore à le trier parmi celles qui ont
 * décidé ; la ligne pour tout le chantier, ou toutes les lignes d'entreprise, portent cette décision. Avec seulement des lignes
 * d'entreprise, une entreprise sans ligne n'a rien décidé : on ne peut pas dire « pour tout le monde » sans connaître les
 * entreprises concernées (concernees).
 */
export function decidePourTous(lignes: readonly LigneTri[], decision: string, concernees: readonly string[] = []): boolean {
  if (lignes.length === 0) return false;
  const chantier = lignes.find((l) => l.company_id === null);
  const ids = new Set([...concernees, ...lignes.filter((l) => l.company_id !== null).map((l) => l.company_id!)]);
  if (ids.size === 0) return chantier?.decision === decision;
  return [...ids].every((id) => decisionPour(lignes, id)?.decision === decision);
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

/**
 * Pour qui « Annuler la décision » (fiche complète : le chemin de « Remettre à trier ») défait les décisions de ce chantier : « pour tout le
 * groupe » dès qu'une décision vaut pour tout le chantier (ancien Tri), sinon « pour » les entreprises qui ont décidé (noms) ;
 * null sans décision.
 */
export function porteeAnnulation(lignes: readonly LigneTri[], nom: (companyId: string) => string | null): string | null {
  if (lignes.length === 0) return null;
  if (lignes.some((l) => l.company_id === null)) return "pour tout le groupe";
  const noms = [...new Set(lignes.flatMap((l) => (l.company_id ? [nom(l.company_id) ?? "une entreprise"] : [])))];
  const liste = noms.length <= 1 ? (noms[0] ?? "") : `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
  return `pour ${liste}`;
}
