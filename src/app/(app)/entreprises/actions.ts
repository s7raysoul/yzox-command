"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import type { TablesInsert } from "@/lib/database.types";
import { CANTON_CODES, CFC_LABELS, PROJECT_SIZE_CODES } from "@/lib/referentiels";

export type CompanyFormState = { error?: string };

function text(formData: FormData, key: string) {
  const value = String(formData.get(key) ?? "").trim();
  return value === "" ? null : value;
}

function parseCompany(formData: FormData): TablesInsert<"companies"> | string {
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

  return {
    name,
    activity_description: text(formData, "activity_description"),
    cfc_codes: formData.getAll("cfc_codes").map(String).filter((c) => c in CFC_LABELS),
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
    is_active: formData.get("is_active") === "on",
  };
}

export async function createCompany(_prev: CompanyFormState, formData: FormData): Promise<CompanyFormState> {
  const { supabase } = await requireUser();
  const company = parseCompany(formData);
  if (typeof company === "string") return { error: company };

  const { error } = await supabase.from("companies").insert(company);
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
  const company = parseCompany(formData);
  if (typeof company === "string") return { error: company };

  const { error } = await supabase.from("companies").update(company).eq("id", id);
  if (error) return { error: "L'enregistrement a échoué. Réessayez." };

  revalidatePath("/", "layout");
  redirect("/entreprises");
}

export async function deleteCompany(id: string) {
  const { supabase } = await requireUser();
  await supabase.from("companies").delete().eq("id", id);
  revalidatePath("/", "layout");
  redirect("/entreprises");
}
