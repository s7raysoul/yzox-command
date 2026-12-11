"use server";

import { revalidatePath } from "next/cache";
import { supprimerDuStockage } from "@/lib/stockage";
import { PRICE_BUCKET, checkPriceItem, importPriceFile } from "@/estimates/library";
import { formatPercent, formatQuantity, parsePercent } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";

/** `id` : le prix créé par addPriceItem (« Devis à comparer » le garde avec le geste qui l'a créé). */
type ActionResult = { error?: string; message?: string; id?: string } | null;

function fields(formData: FormData) {
  return {
    cfc: String(formData.get("cfc") ?? ""),
    designation: String(formData.get("designation") ?? ""),
    unit: String(formData.get("unit") ?? ""),
    unit_price: String(formData.get("unit_price") ?? ""),
    notes: String(formData.get("notes") ?? ""),
  };
}

export async function addPriceItem(companyId: string, _prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(companyId)) return { error: "Entreprise introuvable." };
  const checked = checkPriceItem(fields(formData));
  if ("error" in checked) return { error: checked.error };

  const { data, error } = await supabase.from("price_items").insert({ ...checked.value, company_id: companyId }).select("id").single();
  if (error || !data) return { error: "Enregistrement impossible." };
  revalidatePath(`/entreprises/${companyId}/prix`);
  revalidatePath(`/entreprises/${companyId}`);
  return { message: "Prix ajouté.", id: data.id };
}

export async function savePriceItem(itemId: string, _prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(itemId)) return { error: "Prix introuvable." };
  const checked = checkPriceItem(fields(formData));
  if ("error" in checked) return { error: checked.error };

  const { data, error } = await supabase.from("price_items").update(checked.value).eq("id", itemId).select("company_id").maybeSingle();
  if (error || !data) return { error: "Enregistrement impossible." };
  revalidatePath(`/entreprises/${data.company_id}/prix`);
  return { message: "Enregistré." };
}

export async function deletePriceItem(itemId: string): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(itemId)) return { error: "Prix introuvable." };
  const { data, error } = await supabase.from("price_items").delete().eq("id", itemId).select("company_id").maybeSingle();
  if (error || !data) return { error: "Suppression impossible." };
  revalidatePath(`/entreprises/${data.company_id}/prix`);
  revalidatePath(`/entreprises/${data.company_id}`);
  return { message: "Prix supprimé." };
}

/**
 * Importe une liste de prix Excel ou CSV déjà déposée par le navigateur dans le stockage
 * (prix/<entreprise>/<uuid>/<nom du fichier>) : le fichier ne transite jamais par cette action.
 */
export async function importPriceItems(companyId: string, path: string, replace: boolean): Promise<{ error?: string; message?: string }> {
  const { supabase, user } = await requireUser();
  // Avant toute écriture par la clé de service (la suppression du fichier déposé) : un compte hors de l'équipe s'arrête ici.
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  const [root, folder, unique, name, ...rest] = String(path ?? "").split("/");
  const validPath =
    UUID_RE.test(companyId) &&
    root === "prix" &&
    folder === companyId &&
    UUID_RE.test(unique ?? "") &&
    /^[\w.-]+$/.test(name ?? "") &&
    name !== "." &&
    name !== ".." &&
    rest.length === 0;
  if (!validPath) return { error: "Fichier invalide : déposez-le à nouveau." };

  const admin = createAdminClient();
  const { data: company } = await supabase.from("companies").select("id").eq("id", companyId).maybeSingle();
  if (!company) {
    await supprimerDuStockage(admin.storage.from(PRICE_BUCKET), [path], "liste de prix déposée");
    return { error: "Entreprise introuvable." };
  }

  const result = await importPriceFile(supabase, admin, { companyId, path, replace: replace === true });
  revalidatePath(`/entreprises/${companyId}/prix`);
  revalidatePath(`/entreprises/${companyId}`);
  return result;
}

/**
 * Applique une variation en pour cent à toute la bibliothèque de l'entreprise (fonction SQL index_price_items, une
 * seule requête soumise aux règles d'accès). Les devis déjà établis gardent leurs prix.
 */
export async function indexPriceItems(companyId: string, percentText: string): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(companyId)) return { error: "Entreprise introuvable." };
  const percent = parsePercent(String(percentText ?? ""));
  if ("error" in percent) return { error: percent.error };

  const { data: company } = await supabase.from("companies").select("id").eq("id", companyId).maybeSingle();
  if (!company) return { error: "Entreprise introuvable." };

  const { data: count, error } = await supabase.rpc("index_price_items", { p_company_id: companyId, p_percent: percent.value });
  if (error || count == null) return { error: "Mise à jour impossible : réessayez." };
  revalidatePath(`/entreprises/${companyId}/prix`);
  revalidatePath(`/entreprises/${companyId}`);
  if (count === 0) return { message: "Aucun prix à mettre à jour." };
  return { message: `${formatQuantity(count)} prix mis à jour (${formatPercent(percent.value)}).` };
}
