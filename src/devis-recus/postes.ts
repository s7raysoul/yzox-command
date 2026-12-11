import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPriceItems } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { readPositions } from "@/quotes/positions";
import type { PosteDuPatron } from "./comparaison";
import { postesDeLaBibliotheque, postesDuDevis } from "./rapprochement";

// Les postes de la cible d'une comparaison (lot « devis reçus ») : sa bibliothèque (price_items, lue seulement), ou les postes
// chiffrés d'un de ses devis, avec leurs quantités. Lus par la tâche de fond (clé de service) et par les actions des écrans
// (session de l'administrateur). Aucun import de Next.

type Client = SupabaseClient<Database>;

export async function postesDeLaCible(client: Client, comp: { company_id: string; cible: string; quote_id: string | null }): Promise<(PosteDuPatron & { quantite: number })[]> {
  // Son devis cible a été effacé (devis_efface_le posé, quote_id à null) : plus aucun poste ; la comparaison se lit seulement.
  if (comp.cible === "devis" && !comp.quote_id) return [];
  if (comp.cible === "devis" && comp.quote_id) {
    const { data, error } = await client.from("quotes").select("id, company_id, positions").eq("id", comp.quote_id).maybeSingle();
    if (error || !data || data.company_id !== comp.company_id) throw new Error("Votre devis n'a pas pu être lu : il a peut-être été effacé.");
    const positions = readPositions(data.positions);
    return postesDuDevis(data.id, positions).map((p) => ({ ...p, quantite: positions[Number(p.id.split(":")[2])]?.quantity ?? 1 }));
  }
  return postesDeLaBibliotheque(await loadPriceItems(client, comp.company_id)).map((p) => ({ ...p, quantite: 1 }));
}
