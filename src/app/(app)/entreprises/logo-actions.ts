"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { LOGO_BUCKET } from "@/quotes/limits";

type ActionResult = { error?: string; message?: string };

/** Chemin d'un logo déposé par le navigateur : <entreprise>/<uuid>.png ou .jpg, vérifié segment par segment. */
function isLogoPath(companyId: string, path: string) {
  const [folder, name, ...rest] = path.split("/");
  const match = /^(.+)\.(png|jpg)$/.exec(name ?? "");
  return folder === companyId && Boolean(match && UUID_RE.test(match[1])) && rest.length === 0;
}

/**
 * Enregistre le logo des devis. Le fichier a déjà été déposé par le navigateur dans le dépôt « logos » : seul son chemin
 * arrive ici. L'ancien logo est supprimé ; si l'enregistrement échoue, c'est le nouveau qui l'est.
 */
export async function saveLogo(companyId: string, path: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const logoPath = String(path ?? "");
  if (!UUID_RE.test(companyId) || !isLogoPath(companyId, logoPath)) return { error: "Logo introuvable : déposez-le à nouveau." };
  const storage = supabase.storage.from(LOGO_BUCKET);

  const { data: company } = await supabase.from("companies").select("logo_path").eq("id", companyId).maybeSingle();
  if (!company) {
    await storage.remove([logoPath]);
    return { error: "Entreprise introuvable." };
  }
  const { data: saved, error } = await supabase.from("companies").update({ logo_path: logoPath }).eq("id", companyId).select("id");
  if (error || !saved?.length) {
    await storage.remove([logoPath]);
    return { error: "Enregistrement du logo impossible. Réessayez." };
  }
  if (company.logo_path && company.logo_path !== logoPath) await storage.remove([company.logo_path]);

  revalidatePath(`/entreprises/${companyId}`);
  return { message: "Logo enregistré." };
}

/** Retire le logo : la fiche d'abord (les devis n'y renvoient plus), puis le fichier. */
export async function removeLogo(companyId: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(companyId)) return { error: "Entreprise introuvable." };
  const { data: company } = await supabase.from("companies").select("logo_path").eq("id", companyId).maybeSingle();
  if (!company) return { error: "Entreprise introuvable." };

  if (company.logo_path) {
    const { error } = await supabase.from("companies").update({ logo_path: null }).eq("id", companyId);
    if (error) return { error: "Retrait du logo impossible. Réessayez." };
    await supabase.storage.from(LOGO_BUCKET).remove([company.logo_path]);
  }

  revalidatePath(`/entreprises/${companyId}`);
  return { message: "Logo retiré." };
}
