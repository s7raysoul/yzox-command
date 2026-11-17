import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICE_BUCKET } from "@/estimates/library";
import { supprimerDuStockage } from "@/lib/stockage";
import type { Database } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";
import { MAX_PLAN_BYTES, MAX_PLANS, MAX_PLANS_BYTES } from "./limits";

// Plans déposés par le navigateur dans le dépôt « dossiers » (insertion seule pour l'équipe) : seul le serveur, avec la
// clé de service, les liste, les lit et les supprime.

type Admin = SupabaseClient<Database>;
export type StoredPlan = { path: string; name: string; size: number };

/** Dossier plans/<entreprise>/<uuid> d'un devis, vérifié segment par segment. */
export function isPlanFolder(companyId: string, folder: string) {
  const [root, company, unique, ...rest] = String(folder ?? "").split("/");
  return root === "plans" && UUID_RE.test(companyId) && company === companyId && UUID_RE.test(unique ?? "") && rest.length === 0;
}

/** Plans du dossier, avec leur taille ; un nom ou un format inattendu rend tout le dossier invalide. */
export async function listPlans(admin: Admin, folder: string): Promise<{ plans: StoredPlan[] } | { error: string }> {
  const { data, error } = await admin.storage.from(PRICE_BUCKET).list(folder, { limit: 100, sortBy: { column: "name", order: "asc" } });
  if (error) return { error: "Lecture des plans déposés impossible : réessayez." };
  const plans = (data ?? [])
    .filter((o) => o.id)
    .map((o) => ({ path: `${folder}/${o.name}`, name: o.name, size: Number((o.metadata as { size?: number } | null)?.size ?? 0) }));
  if (plans.length === 0) return { error: "Ajoutez au moins un plan." };
  if (plans.length > MAX_PLANS) return { error: `${MAX_PLANS} plans au maximum.` };
  const bad = plans.find((p) => !/^[\w.-]+\.(pdf|jpe?g|png|webp)$/i.test(p.name));
  if (bad) return { error: `Format non accepté : « ${bad.name} ». Plans acceptés : PDF, JPEG, PNG ou WebP.` };
  const big = plans.find((p) => p.size > MAX_PLAN_BYTES);
  if (big) return { error: `« ${big.name} » dépasse 50 Mo.` };
  if (plans.reduce((sum, p) => sum + p.size, 0) > MAX_PLANS_BYTES) return { error: "Les plans dépassent 100 Mo en tout." };
  return { plans };
}

/** Supprime tous les fichiers du dossier (plans lus, refusés ou abandonnés). */
export async function removePlanFolder(admin: Admin, folder: string) {
  const storage = admin.storage.from(PRICE_BUCKET);
  const { data } = await storage.list(folder, { limit: 1000 });
  const paths = (data ?? []).filter((o) => o.id).map((o) => `${folder}/${o.name}`);
  if (paths.length > 0) await supprimerDuStockage(storage, paths, "retirer les plans d'un devis");
}
