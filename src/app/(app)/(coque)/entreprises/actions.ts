"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isAdmin, requireUser } from "@/lib/auth";
import type { TablesInsert } from "@/lib/database.types";
import { geocodeLocality } from "@/lib/geocode";
import { metiersAEnregistrer } from "@/companies/metiers";
import { CANTON_CODES, PROJECT_SIZE_CODES } from "@/lib/referentiels";
import { LOGO_BUCKET } from "@/quotes/limits";
import { UUID_RE } from "@/lib/validation";
import { reporterCarteDansLettres } from "@/offers/carte-lettres";
import { supprimerEntreprise } from "./suppression";

export type CompanyFormState = { error?: string };

function text(formData: FormData, key: string) {
  const value = String(formData.get(key) ?? "").trim();
  return value === "" ? null : value;
}

/** Fiche lue du formulaire. metiersDeLaFiche : codes déjà enregistrés (modification), conservés s'ils restent cochés. */
function parseCompany(formData: FormData, metiersDeLaFiche: readonly string[] = []): TablesInsert<"companies"> | string {
  const name = text(formData, "name");
  if (!name) return "Le nom de l'entreprise est obligatoire.";

  const cantons = formData.getAll("cantons").map(String).filter((c) => CANTON_CODES.includes(c));
  if (cantons.length === 0) return "Choisissez au moins un canton.";

  const radiusRaw = text(formData, "radius_km");
  const radius = radiusRaw === null ? null : Number(radiusRaw);
  if (radius !== null && (!Number.isInteger(radius) || radius <= 0)) {
    return "Le rayon doit être un nombre entier de kilomètres.";
  }

  const email = text(formData, "email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "L'adresse e-mail n'est pas valide.";

  const employees = optionalInteger(text(formData, "employees_count"));
  const founded = optionalInteger(text(formData, "founded_year"));
  if (Number.isNaN(employees)) return "L'effectif doit être un nombre entier.";
  if (Number.isNaN(founded) || (founded !== null && (founded < 1800 || founded > 2100))) {
    return "L'année de fondation n'est pas valide.";
  }

  // Vide : 30 jours, comme à la création de la colonne.
  const validity = optionalInteger(text(formData, "quote_validity_days")) ?? 30;
  if (Number.isNaN(validity) || validity < 1 || validity > 365) return "La validité des devis doit être un nombre de jours entre 1 et 365.";
  const paymentTerms = text(formData, "quote_payment_terms");
  if (paymentTerms && paymentTerms.length > 500) return "Les conditions de paiement sont trop longues (500 caractères au maximum).";

  return {
    name,
    activity_description: text(formData, "activity_description"),
    cfc_codes: metiersAEnregistrer(formData.getAll("cfc_codes").map(String), metiersDeLaFiche),
    cantons,
    communes: (text(formData, "communes") ?? "")
      .split(/[,\n]/)
      .map((c) => c.trim())
      .filter(Boolean),
    base_locality: text(formData, "base_locality"),
    radius_km: radius,
    project_sizes: formData.getAll("project_sizes").map(String).filter((s) => PROJECT_SIZE_CODES.includes(s)),
    wants_public_tenders: formData.get("wants_public_tenders") === "on",
    email,
    phone: text(formData, "phone"),
    website: text(formData, "website"),
    address: text(formData, "address"),
    signature: text(formData, "signature"),
    reference_projects: text(formData, "reference_projects"),
    letter_template: text(formData, "letter_template"),
    legal_name: text(formData, "legal_name"),
    uid_number: text(formData, "uid_number"),
    signatory_name: text(formData, "signatory_name"),
    signatory_role: text(formData, "signatory_role"),
    contact_name: text(formData, "contact_name"),
    employees_count: employees,
    founded_year: founded,
    insurance_rc: text(formData, "insurance_rc"),
    certifications: text(formData, "certifications"),
    presentation: text(formData, "presentation"),
    quote_validity_days: validity,
    quote_payment_terms: paymentTerms,
    is_active: formData.get("is_active") === "on",
  };
}

/** Position de la localité de base (geo.admin.ch) : null si vide, introuvable ou service indisponible. */
async function basePosition(locality: string | null) {
  const found = locality ? await geocodeLocality(locality).catch(() => null) : null;
  return { base_east: found?.east ?? null, base_north: found?.north ?? null, base_label: found?.label ?? null };
}

/** Entier facultatif : null si vide, NaN si invalide. */
function optionalInteger(value: string | null) {
  if (value === null) return null;
  const n = Number(value);
  return Number.isInteger(n) ? n : NaN;
}

export async function createCompany(_prev: CompanyFormState, formData: FormData): Promise<CompanyFormState> {
  const { supabase } = await requireUser();
  const company = parseCompany(formData);
  if (typeof company === "string") return { error: company };

  const position = await basePosition(company.base_locality ?? null);
  const { error } = await supabase.from("companies").insert({ ...company, ...position });
  if (error) return { error: "L'enregistrement a échoué. Réessayez." };

  revalidatePath("/", "layout");
  redirect("/entreprises");
}

export async function updateCompany(
  id: string,
  _prev: CompanyFormState,
  formData: FormData,
): Promise<CompanyFormState> {
  const { supabase } = await requireUser();
  // Codes déjà dans la fiche : un code absent de la liste de l'écran reste s'il est toujours coché (jamais effacé en silence).
  const { data: stored } = await supabase.from("companies").select("base_locality, base_east, cfc_codes").eq("id", id).maybeSingle();
  const company = parseCompany(formData, stored?.cfc_codes ?? []);
  if (typeof company === "string") return { error: company };

  // Localité inchangée et déjà située : on garde la position ; sinon on la recherche à nouveau.
  const unchanged = stored?.base_locality === company.base_locality && stored?.base_east != null;
  const position = unchanged ? {} : await basePosition(company.base_locality ?? null);
  const { error } = await supabase.from("companies").update({ ...company, ...position }).eq("id", id);
  if (error) return { error: "L'enregistrement a échoué. Réessayez." };
  // La carte se reporte dans les lettres en préparation de l'entreprise (accord du patron du 16.11.2026) ; la liste des
  // entreprises dit combien de lettres ont été complétées, ou que le report a échoué.
  const report = UUID_RE.test(id) ? await reporterCarteDansLettres(supabase, { companyId: id }) : null;

  revalidatePath("/", "layout");
  if (report?.error) redirect("/entreprises?reprises=erreur");
  if (report && report.total > 0) redirect(`/entreprises?reprises=${report.total}&lettres=${report.lettres.length}`);
  redirect("/entreprises");
}

/**
 * Supprime une entreprise : réservé aux administrateurs (supprimerEntreprise refuse un membre avant toute écriture). Rend
 * { error } en mots si c'est refusé ou si la base refuse ; supprimée, retour à la liste.
 */
export async function deleteCompany(id: string): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  const rendu = await supprimerEntreprise(id, {
    estAdministrateur: () => isAdmin(supabase, user.id),
    cheminsDocuments: async (companyId) => {
      const { data } = await supabase.from("company_documents").select("storage_path").eq("company_id", companyId).limit(1000);
      return (data ?? []).map((d) => d.storage_path);
    },
    retirerDocuments: async (chemins) => {
      await supabase.storage.from("documents").remove(chemins);
    },
    cheminLogo: async (companyId) => {
      const { data } = await supabase.from("companies").select("logo_path").eq("id", companyId).maybeSingle();
      return data?.logo_path ?? null;
    },
    retirerLogo: async (chemin) => {
      await supabase.storage.from(LOGO_BUCKET).remove([chemin]);
    },
    supprimerFiche: async (companyId) => {
      const { error } = await supabase.from("companies").delete().eq("id", companyId);
      return error ? { error: "La suppression a échoué. Réessayez." } : {};
    },
  });
  if (rendu.error) return { error: rendu.error };
  revalidatePath("/", "layout");
  redirect("/entreprises");
}
