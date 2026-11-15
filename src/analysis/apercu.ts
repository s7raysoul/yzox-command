import type { Tables } from "@/lib/database.types";

// Aperçu de la pertinence d'une analyse pas encore enregistrée (module pur), pour la relecture « à blanc » : même règle
// que la vue project_matches (supabase/migrations/20261115120000_pertinence_code_exact.sql), qui reste la seule à
// compter dans l'application. La relecture compare cet aperçu à la vue sur l'analyse en place et prévient s'ils
// divergent ; après une écriture, elle relit la vue elle-même.

export type CompanyForMatch = Pick<
  Tables<"companies">,
  | "id"
  | "name"
  | "short_name"
  | "is_active"
  | "cfc_codes"
  | "cantons"
  | "project_sizes"
  | "wants_public_tenders"
  | "radius_km"
  | "base_east"
  | "base_north"
>;
export type ProjectForMatch = Pick<Tables<"projects">, "canton" | "kind" | "lv95_east" | "lv95_north" | "lat">;
export type AnalysisForMatch = {
  error: string | null;
  is_relevant_work: boolean | null;
  size: string | null;
  trades: { cfc: string; confidence: string; reason?: string }[];
};
export type MatchPreview = { company_id: string; score: number; matched_cfc: string[] };

const CONFIDENCE: Record<string, number> = { haute: 3, moyenne: 2 };

/** La fiche porte le code noté par l'IA, ou un code dont il est un sous-code (fiche « 24 », IA « 24.1 »). */
function codeMatches(ficheCode: string, cfc: string) {
  return cfc === ficheCode || cfc.startsWith(`${ficheCode}.`);
}

export function previewMatches(
  project: ProjectForMatch,
  analysis: AnalysisForMatch | null,
  companies: readonly CompanyForMatch[],
): MatchPreview[] {
  if (!analysis || analysis.error !== null || analysis.is_relevant_work === false) return [];
  const result: MatchPreview[] = [];
  for (const c of companies) {
    if (!c.is_active || !c.cantons.includes(project.canton)) continue;
    if (analysis.size !== null && !c.project_sizes.includes(analysis.size)) continue;
    if (project.kind === "appel_offres" && !c.wants_public_tenders) continue;
    if (
      c.radius_km !== null &&
      c.base_east !== null &&
      c.base_north !== null &&
      project.lat !== null &&
      project.lv95_east !== null &&
      project.lv95_north !== null &&
      Math.hypot(project.lv95_east - c.base_east, project.lv95_north - c.base_north) > c.radius_km * 1000
    ) {
      continue;
    }
    let score = 0;
    const matched = new Set<string>();
    for (const t of analysis.trades) {
      if (!c.cfc_codes.some((code) => codeMatches(code, t.cfc))) continue;
      const exact = c.cfc_codes.includes(t.cfc) ? 0 : 1;
      score = Math.max(score, Math.max(1, (CONFIDENCE[t.confidence] ?? 1) - exact));
      matched.add(t.cfc);
    }
    if (matched.size > 0) result.push({ company_id: c.id, score, matched_cfc: [...matched].sort() });
  }
  return result;
}
