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

const vide = (v: string | number | null | undefined) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/**
 * Ce que le Word d'une offre laisserait « [à compléter] » dans « Renseignements sur le soumissionnaire » (bidderInfo ; la base
 * les compte : draft_readiness.fiche_manques), en mots simples et rangé par l'endroit où cela se complète : la carte de
 * l'entreprise (adresse, téléphone, e-mail, signataire : panneau-carte) ou sa fiche complète (le reste, dont le site web). La raison sociale a toujours le nom en repli.
 */
export function manquesDuSoumissionnaire(
  company: Pick<
    Tables<"companies">,
    "address" | "phone" | "email" | "website" | "signatory_name" | "signatory_role" | "uid_number" | "contact_name" | "employees_count" | "founded_year" | "insurance_rc" | "certifications"
  >,
): { carte: string[]; fiche: string[] } {
  const carte = [
    vide(company.address) && "l'adresse",
    vide(company.phone) && "le téléphone",
    vide(company.email) && "l'e-mail",
    vide(company.signatory_name) && vide(company.signatory_role) && "le signataire",
  ].filter((x): x is string => Boolean(x));
  const fiche = [
    vide(company.uid_number) && "le numéro IDE",
    vide(company.website) && "le site web",
    vide(company.contact_name) && "l'interlocuteur",
    vide(company.employees_count) && "l'effectif",
    vide(company.founded_year) && "l'année de fondation",
    vide(company.insurance_rc) && "l'assurance RC",
    vide(company.certifications) && "les certifications",
  ].filter((x): x is string => Boolean(x));
  return { carte, fiche };
}

const enMots = (l: readonly string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} et ${l.at(-1)}` : (l[0] ?? ""));

/**
 * La ligne de l'écran de l'offre (sans refaire l'ancien tableau) : « Le Word les laisserait vides. Sur la carte de
 * Charpente : l'adresse et le téléphone. Sur sa fiche : le numéro IDE et l'assurance RC. » null : rien ne manque.
 */
export function texteSoumissionnaire(m: { carte: readonly string[]; fiche: readonly string[] }, deNomCourt: string): string | null {
  if (m.carte.length + m.fiche.length === 0) return null;
  const surLaCarte = m.carte.length > 0 ? `Sur la carte ${deNomCourt} : ${enMots(m.carte)}.` : null;
  const surLaFiche = m.fiche.length > 0 ? `${surLaCarte ? "Sur sa fiche" : `Sur la fiche ${deNomCourt}`} : ${enMots(m.fiche)}.` : null;
  const un = m.carte.length + m.fiche.length === 1;
  return [un ? "Le Word le laisserait vide." : "Le Word les laisserait vides.", surLaCarte, surLaFiche].filter(Boolean).join(" ");
}
