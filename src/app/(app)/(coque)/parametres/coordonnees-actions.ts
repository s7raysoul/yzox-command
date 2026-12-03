"use server";

import { revalidatePath } from "next/cache";
import { lirePlafondSaisi } from "@/architects/reglages";
import { dollars } from "@/architects/phrases";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";

type Etat = { error?: string; message?: string } | null;

/**
 * Le plafond mensuel de la recherche des coordonnées des architectes, réservé aux administrateurs (vérifié ici, et par la base :
 * regler_budget_coordonnees refuse un membre). 0 : aucune recherche ne part.
 */
export async function reglerPlafondCoordonnees(_prev: Etat, formData: FormData): Promise<Etat> {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  const lu = lirePlafondSaisi(formData.get("plafond"));
  if ("error" in lu) return { error: lu.error };
  const { error } = await supabase.rpc("regler_budget_coordonnees", { p_budget_usd: lu.usd });
  if (error) return { error: error.code === "42501" ? ADMIN_ONLY : "Enregistrement impossible. Réessayez." };
  revalidatePath("/parametres");
  return {
    message: lu.usd === 0 ? "Enregistré : plafond à 0 $, aucune recherche ne partira." : `Enregistré : la recherche s'arrête à ${dollars(lu.usd)} ce mois-ci.`,
  };
}
