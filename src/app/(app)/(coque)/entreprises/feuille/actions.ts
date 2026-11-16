"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { geocodeLocality } from "@/lib/geocode";
import { UUID_RE } from "@/lib/validation";
import { validerCarte } from "@/companies/carte";
import { reporterCarteDansLettres } from "@/offers/carte-lettres";

export type SheetState = { error?: string; message?: string } | null;

const CHAMPS = ["signatory_name", "phone", "email", "base_locality"] as const;
// Plus que ce que la fiche affiche : une saisie collée par erreur (texte entier) ne passe pas.
const MAX_CHAMP = 200;
const MAX_ENTREPRISES = 50;
const NBSP = "\u00a0";

/**
 * Position de la localité de base (geo.admin.ch), même règle que basePosition d'entreprises/actions.ts : null si vide,
 * introuvable ou service indisponible. Privée : exportée d'un fichier « use server », elle deviendrait une action appelable
 * sans session.
 */
async function positionDe(locality: string | null) {
  const found = locality ? await geocodeLocality(locality).catch(() => null) : null;
  return { base_east: found?.east ?? null, base_north: found?.north ?? null, base_label: found?.label ?? null };
}

/**
 * Feuille des entreprises : signataire, téléphone, e-mail et localité de base de chaque entreprise reçue (`ids`, champs
 * `{champ}:{id}`), rien d'autre de la fiche. Vide → null. Une localité changée est de nouveau située (geo.admin.ch), comme
 * updateCompany ; introuvable, elle est enregistrée quand même, sans position.
 */
export async function saveCompanySheet(_prev: SheetState, formData: FormData): Promise<SheetState> {
  const { supabase } = await requireUser();
  const ids = [...new Set(formData.getAll("ids").map(String))];
  if (ids.length === 0 || ids.length > MAX_ENTREPRISES || ids.some((id) => !UUID_RE.test(id))) return { error: "Entreprise introuvable." };

  const { data: stored, error: readError } = await supabase.from("companies").select("id, name, base_locality, base_east").in("id", ids);
  if (readError) return { error: "Lecture des fiches impossible : réessayez." };
  const byId = new Map((stored ?? []).map((c) => [c.id, c]));
  if (ids.some((id) => !byId.has(id))) return { error: "Entreprise introuvable." };

  // Tout est contrôlé avant la première écriture : une erreur n'enregistre rien.
  const updates = [];
  for (const id of ids) {
    const company = byId.get(id)!;
    const values: Partial<Record<(typeof CHAMPS)[number], string | null>> = {};
    for (const champ of CHAMPS) {
      const key = `${champ}:${id}`;
      if (!formData.has(key)) continue;
      const value = String(formData.get(key) ?? "").trim();
      if (value.length > MAX_CHAMP) return { error: `Un champ de ${company.name} est trop long (${MAX_CHAMP} caractères au plus).` };
      values[champ] = value === "" ? null : value;
    }
    // La même règle que la carte de l'entreprise (src/companies/carte.ts) pour le signataire, le téléphone et l'e-mail.
    const carte = validerCarte({ ...("signatory_name" in values ? { signatory_name: values.signatory_name } : {}), ...("phone" in values ? { phone: values.phone } : {}), ...("email" in values ? { email: values.email } : {}) }, { address: null });
    if ("error" in carte) return { error: `${company.name} : ${carte.error}` };
    Object.assign(values, carte.colonnes);
    updates.push({ id, company, values });
  }

  for (const { id, company, values } of updates) {
    // Localité inchangée et déjà située : on garde la position ; sinon on la recherche à nouveau.
    const changed = "base_locality" in values && !(company.base_locality === values.base_locality && company.base_east != null);
    const position = changed ? await positionDe(values.base_locality ?? null) : {};
    const { error } = await supabase
      .from("companies")
      .update({ ...values, ...position })
      .eq("id", id);
    if (error) return { error: `L'enregistrement de ${company.name} a échoué. Réessayez.` };
  }

  // Les coordonnées remplies se reportent dans les lettres en préparation (accord du patron du 16.11.2026).
  let repris = 0;
  for (const { id } of updates) repris += (await reporterCarteDansLettres(supabase, { companyId: id })).total;
  revalidatePath("/", "layout");
  const k = updates.length;
  const dans = repris > 0 ? ` ${repris} ${repris > 1 ? "informations reprises" : "information reprise"} dans les lettres en préparation.` : "";
  return { message: `Feuille enregistrée${NBSP}: ${k} entreprise${k > 1 ? "s" : ""}.${dans}` };
}
