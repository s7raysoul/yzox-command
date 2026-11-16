"use server";

import { revalidatePath } from "next/cache";
import { applyPrices, type EstimatePosition } from "@/estimates/positions";
import { CHIFFRAGE_REFAIT, lirePrixSaisis } from "@/estimates/saisie";
import { OFFRE_DEPOSEE_CHIFFRAGE, offreDeposee } from "@/estimates/run";
import type { Json } from "@/lib/database.types";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

type ActionResult = { error?: string; message?: string } | null;

/** Enregistre les prix unitaires modifiés dans le tableau du chiffrage ; les totaux sont recalculés ici. */
export async function updateEstimatePrices(estimateId: string, _prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(estimateId)) return { error: "Chiffrage introuvable." };

  const { data: estimate } = await supabase
    .from("estimates")
    .select("project_id, company_id, status, positions, updated_at")
    .eq("id", estimateId)
    .maybeSingle();
  if (!estimate) return { error: "Chiffrage introuvable." };
  if (estimate.status !== "done") return { error: "Le chiffrage n'est pas terminé." };
  // Une offre déposée : son chiffrage ne se modifie plus (la base le refuse aussi, 55000).
  if (await offreDeposee(supabase, estimate.project_id, estimate.company_id)) return { error: OFFRE_DEPOSEE_CHIFFRAGE };
  const positions = (estimate.positions ?? []) as unknown as EstimatePosition[];

  // Champs « price_<feuille>-<ligne> » (vide = position sans prix ; sinon un montant positif en CHF, 4 décimales au plus) et
  // « lu », la date d'enregistrement du chiffrage affiché : s'il a été refait entre-temps, rien n'est écrit.
  const saisie = lirePrixSaisis(positions, formData.entries(), estimate.updated_at);
  if ("error" in saisie) return { error: saisie.error };

  const updated = applyPrices(positions, saisie.prices);
  const { data: ecrit, error } = await supabase
    .from("estimates")
    .update({ positions: updated.positions as unknown as NonNullable<Json>, total: updated.total })
    .eq("id", estimateId)
    .eq("updated_at", estimate.updated_at)
    .select("id");
  if (error) return { error: error.code === "55000" ? OFFRE_DEPOSEE_CHIFFRAGE : "Enregistrement impossible." };
  if (!ecrit?.length) return { error: CHIFFRAGE_REFAIT };

  revalidatePath(`/projets/${estimate.project_id}`);
  return { message: "Prix enregistrés, totaux recalculés." };
}
