"use server";

import { revalidatePath } from "next/cache";
import { parseSwissNumber } from "@/estimates/numbers";
import { applyPrices, type EstimatePosition } from "@/estimates/positions";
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
    .select("project_id, status, positions")
    .eq("id", estimateId)
    .maybeSingle();
  if (!estimate) return { error: "Chiffrage introuvable." };
  if (estimate.status !== "done") return { error: "Le chiffrage n'est pas terminé." };
  const positions = (estimate.positions ?? []) as unknown as EstimatePosition[];

  // Champs « price_<index> » : vide = position sans prix ; sinon un montant positif en CHF.
  const prices = new Map<number, number | null>();
  for (let i = 0; i < positions.length; i++) {
    const raw = formData.get(`price_${i}`);
    if (raw === null) continue;
    const price = parseSwissNumber(String(raw));
    if (price !== null && (Number.isNaN(price) || price < 0 || price > 1_000_000_000)) {
      const label = positions[i].position ?? `ligne ${positions[i].row}`;
      return { error: `Prix invalide pour la position ${label} : indiquez un montant en CHF, par exemple 45.50.` };
    }
    prices.set(i, price);
  }

  const updated = applyPrices(positions, prices);
  const { error } = await supabase
    .from("estimates")
    .update({ positions: updated.positions as unknown as NonNullable<Json>, total: updated.total })
    .eq("id", estimateId);
  if (error) return { error: "Enregistrement impossible." };

  revalidatePath(`/projets/${estimate.project_id}`);
  return { message: "Prix enregistrés, totaux recalculés." };
}
