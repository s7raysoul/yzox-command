import type { Tables } from "@/lib/database.types";

/** Renseignements administratifs du soumissionnaire, repris tels quels de la fiche entreprise (jamais par l'IA). */
export function bidderInfo(company: Tables<"companies">): [string, string | null][] {
  return [
    ["Raison sociale", company.legal_name ?? company.name],
    ["N° IDE", company.uid_number],
    ["Adresse", company.address],
    ["Téléphone", company.phone],
    ["E-mail", company.email],
    ["Site web", company.website],
    ["Interlocuteur", company.contact_name],
    ["Signataire", [company.signatory_name, company.signatory_role].filter(Boolean).join(", ") || null],
    ["Effectif", company.employees_count != null ? String(company.employees_count) : null],
    ["Fondation", company.founded_year != null ? String(company.founded_year) : null],
    ["Assurance RC", company.insurance_rc],
    ["Certifications", company.certifications],
  ];
}
