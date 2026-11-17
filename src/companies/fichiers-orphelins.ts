import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { supprimerDuStockage } from "@/lib/stockage";
import { LOGO_BUCKET } from "@/quotes/limits";

// Rattrapage du matin (tâche « daily ») : les fichiers d'une entreprise qui n'existe plus. La suppression d'une entreprise
// retire sa fiche d'abord, puis ses fichiers (src/app/(app)/(coque)/entreprises/suppression.ts) : un fichier qui n'est pas
// parti à ce moment-là reste orphelin, sans danger, jusqu'ici. Seuls les dossiers « <identifiant d'entreprise>/… » dont
// l'entreprise n'existe plus sont retirés, dans le dépôt des documents et celui des logos ; jamais un dossier d'une
// entreprise qui existe, ni un nom qui n'est pas un identifiant. Clé de service.

type Admin = SupabaseClient<Database>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DEPOTS_DES_ENTREPRISES = ["documents", LOGO_BUCKET] as const;

/** Tous les fichiers d'un dossier, sous-dossiers compris (les documents sont rangés « <entreprise>/<uuid>/<nom> »). */
async function fichiersDe(admin: Admin, depot: string, dossier: string, profondeur = 0): Promise<string[]> {
  const { data, error } = await admin.storage.from(depot).list(dossier, { limit: 1000 });
  if (error) throw new Error(`liste de ${depot}/${dossier} : ${error.message}`);
  const chemins: string[] = [];
  for (const o of data ?? []) {
    const chemin = `${dossier}/${o.name}`;
    if (o.id) chemins.push(chemin);
    else if (profondeur < 3) chemins.push(...(await fichiersDe(admin, depot, chemin, profondeur + 1)));
  }
  return chemins;
}

export async function nettoyerFichiersOrphelins(admin: Admin): Promise<{ dossiers: number; supprimes: number; restes: number }> {
  const { data: entreprises, error } = await admin.from("companies").select("id");
  // Sans la liste des entreprises, on ne sait pas lesquelles existent : on ne touche à rien.
  if (error || !entreprises) throw new Error(`entreprises illisibles : ${error?.message ?? "rien lu"}`);
  const existent = new Set(entreprises.map((c) => c.id));
  let dossiers = 0;
  let supprimes = 0;
  let restes = 0;
  for (const depot of DEPOTS_DES_ENTREPRISES) {
    const { data: racine, error: lecture } = await admin.storage.from(depot).list("", { limit: 1000 });
    if (lecture) throw new Error(`liste de ${depot} : ${lecture.message}`);
    for (const o of racine ?? []) {
      if (o.id || !UUID.test(o.name) || existent.has(o.name)) continue;
      const chemins = await fichiersDe(admin, depot, o.name);
      if (chemins.length === 0) continue;
      dossiers++;
      const r = await supprimerDuStockage(admin.storage.from(depot), chemins, `rattrapage : fichiers d'une entreprise supprimée (${depot})`);
      supprimes += r.supprimes;
      restes += r.restes.length;
    }
  }
  return { dossiers, supprimes, restes };
}
