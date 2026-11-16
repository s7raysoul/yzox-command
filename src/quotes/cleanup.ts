import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICE_BUCKET } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { QUOTE_STALE_MS } from "./limits";
import { isPlanFolder, removePlanFolder } from "./storage";

type Admin = SupabaseClient<Database>;

// Plans déposés mais jamais lus (envoi interrompu, onglet fermé) : supprimés après ce délai.
const ORPHAN_MS = 2 * 60 * 60_000;

/**
 * Rattrapage quotidien des devis sur plans : une lecture interrompue (tâche de fond arrêtée par l'hébergeur) passe en
 * échec, et les plans restés dans le stockage sont supprimés. L'équipe n'a pas le droit de supprimer elle-même.
 */
export async function cleanupQuotes(admin: Admin) {
  const now = Date.now();
  // Plans joints à un devis déjà là (version au-delà de 0 : il a été enregistré) : il redevient prêt, avec l'erreur, ses
  // postes intacts ; jamais un devis perdu pour une lecture interrompue.
  const { data: ajouts } = await admin
    .from("quotes")
    .update({ status: "done", error: "Lecture des plans joints interrompue (délai dépassé) : réessayez avec moins de plans." })
    .eq("status", "processing")
    .gt("version", 0)
    .lt("updated_at", new Date(now - QUOTE_STALE_MS).toISOString())
    .select("id, company_id, plans_folder");
  const { data: nouveaux } = await admin
    .from("quotes")
    .update({ status: "error", error: "Lecture interrompue (délai dépassé) : réessayez avec moins de plans." })
    .eq("status", "processing")
    // Depuis le départ de la lecture (dernière écriture du devis) : des plans joints à un devis ancien ne sont pas « en retard ».
    .lt("updated_at", new Date(now - QUOTE_STALE_MS).toISOString())
    .select("id, company_id, plans_folder");
  const stale = [...(ajouts ?? []), ...(nouveaux ?? [])];

  const { data: active } = await admin.from("quotes").select("plans_folder").eq("status", "processing").not("plans_folder", "is", null);
  const busy = new Set((active ?? []).map((q) => q.plans_folder));
  const storage = admin.storage.from(PRICE_BUCKET);
  let removed = 0;

  const { data: companies } = await storage.list("plans", { limit: 1000 });
  for (const company of (companies ?? []).filter((o) => !o.id)) {
    const { data: folders } = await storage.list(`plans/${company.name}`, { limit: 1000 });
    for (const unique of (folders ?? []).filter((o) => !o.id)) {
      const folder = `plans/${company.name}/${unique.name}`;
      if (busy.has(folder)) continue;
      const { data: files } = await storage.list(folder, { limit: 1000 });
      const newest = Math.max(0, ...(files ?? []).map((f) => Date.parse(f.created_at ?? "") || 0));
      if (now - newest < ORPHAN_MS) continue;
      await removePlanFolder(admin, folder);
      removed++;
    }
  }
  // Les devis passés en échec n'ont plus de plans à lire : leurs plans sont supprimés tout de suite.
  for (const q of stale) {
    if (q.plans_folder && isPlanFolder(q.company_id, q.plans_folder)) await removePlanFolder(admin, q.plans_folder);
  }
  if (stale.length) await admin.from("quotes").update({ plans_folder: null }).in("id", stale.map((q) => q.id));

  return { staleQuotes: stale.length, removedFolders: removed };
}
