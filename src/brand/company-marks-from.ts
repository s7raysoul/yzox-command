import { shortCompanyName } from "@/app/(app)/tri/labels";
import { markLettersFor } from "./mark";
import { materialFor, type Material } from "./material";

// Sceaux des entreprises (module pur) : lettres avec voisines (« FSC », « FSP »), nom court et matière. À part de
// company-marks.ts (lecture par la session) : le plan du jour, lu aussi par l'alerte du matin, ne tire ni Next ni React.

export type CompanyMark = { id: string; name: string; short: string; letters: string; material: Material };

/** Même calcul à partir d'entreprises déjà lues (accueil : la lecture de computeDayPlan, sans aller-retour de plus). */
export function companyMarksFrom(
  companies: readonly { id: string; name: string; mark_letters: string | null; cfc_codes: string[] }[],
): Map<string, CompanyMark> {
  const letters = markLettersFor(companies);
  return new Map(
    companies.map((c) => [
      c.id,
      { id: c.id, name: c.name, short: shortCompanyName(c.name), letters: letters.get(c.id) ?? "?", material: materialFor(c.cfc_codes) },
    ]),
  );
}
