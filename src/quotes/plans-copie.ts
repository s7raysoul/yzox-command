import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICE_BUCKET } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { planFolder } from "./limits";
import { listPlans, removePlanFolder } from "./storage";

// Des plans déposés une fois, lus pour plusieurs entreprises : chaque devis lit sa propre copie (la tâche efface son dossier
// une fois lu), dans plans/<entreprise>/<uuid>. Même copie que l'ancien « Nouveau devis » (startQuotes). Clé de service.

type Admin = SupabaseClient<Database>;

export async function copierLesPlans(admin: Admin, folder: string, companyId: string): Promise<{ folder: string } | { error: string }> {
  const listed = await listPlans(admin, folder);
  if ("error" in listed) return { error: listed.error };
  const target = planFolder(companyId, crypto.randomUUID());
  const storage = admin.storage.from(PRICE_BUCKET);
  const copied = await Promise.all(listed.plans.map((p) => storage.copy(p.path, `${target}/${p.name}`)));
  if (copied.some((c) => c.error)) {
    // Une copie à moitié faite : son dossier est neuf (aucun devis ne le connaît encore), il part tout de suite.
    await removePlanFolder(admin, target);
    return { error: "Copie des plans impossible : réessayez." };
  }
  return { folder: target };
}
