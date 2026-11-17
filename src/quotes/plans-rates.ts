import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICE_BUCKET } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { supprimerDuStockage } from "@/lib/stockage";
import { isPlanFolder } from "./storage";

// Les plans d'un envoi raté (un fichier n'est pas parti) : le navigateur dépose chaque essai dans un nouveau dossier et
// l'équipe n'a pas le droit de supprimer dans le dépôt. Le serveur retire le dossier de l'essai raté, avec la clé de service,
// seulement si c'est bien un dossier de plans de cette entreprise et qu'aucun devis ne s'en sert. Le résultat de la
// suppression est lu : une liste vide veut dire que rien n'a été supprimé (le rattrapage du matin s'en chargera).

type Client = SupabaseClient<Database>;

export const PLANS_NON_RETIRES = "Les plans déjà envoyés n'ont pas pu être retirés : ils le seront automatiquement plus tard.";

export async function retirerPlansRates(
  supabase: Client,
  admin: Client,
  companyId: string,
  folder: string,
): Promise<{ supprimes: number } | { error: string }> {
  if (!isPlanFolder(companyId, folder)) return { error: "Dossier de plans illisible." };
  // L'entreprise doit être visible par la personne connectée (droit de l'équipe).
  const { data: entreprise } = await supabase.from("companies").select("id").eq("id", companyId).maybeSingle();
  if (!entreprise) return { error: "Entreprise introuvable." };
  // Un devis qui s'en sert (lecture lancée entre-temps, autre onglet) : on ne touche à rien.
  const { data: utilise, error: lecture } = await admin.from("quotes").select("id").eq("plans_folder", folder).limit(1);
  if (lecture) return { error: PLANS_NON_RETIRES };
  if (utilise?.length) return { supprimes: 0 };
  const stockage = admin.storage.from(PRICE_BUCKET);
  const { data: fichiers, error: liste } = await stockage.list(folder, { limit: 1000 });
  if (liste) return { error: PLANS_NON_RETIRES };
  const chemins = (fichiers ?? []).filter((o) => o.id).map((o) => `${folder}/${o.name}`);
  if (chemins.length === 0) return { supprimes: 0 };
  // Par supprimerDuStockage, résultat lu : un fichier resté (rien supprimé, sans erreur) est dit, et le rattrapage du matin
  // retire le dossier plus tard (plans déposés jamais lus, après deux heures).
  const r = await supprimerDuStockage(stockage, chemins, "plans d'un envoi raté");
  if (r.restes.length > 0) return { error: PLANS_NON_RETIRES };
  return { supprimes: r.supprimes };
}
