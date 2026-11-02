import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { companyMarksFrom, type CompanyMark } from "./company-marks-from";

// Sceaux de toutes les entreprises (serveur) : lettres avec voisines (« FSC », « FSP »), nom court et matière, calculés une
// fois par requête. Une entreprise inactive compte comme voisine.

export { companyMarksFrom, type CompanyMark };

/** Toutes les entreprises, actives ou non, lues par la session (RLS) ; une lecture par requête. Vide si la lecture échoue. */
export const getCompanyMarks: () => Promise<Map<string, CompanyMark>> = cache(async () => {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("companies").select("id, name, mark_letters, cfc_codes").order("name");
  if (error) console.error("Sceaux : lecture des entreprises impossible", error.message);
  return companyMarksFrom(data ?? []);
});
