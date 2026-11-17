import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Prix de la bibliothèque proposés pendant la frappe d'une désignation (lot 5). Lecture seule : price_items n'est jamais
// écrit ici. Sans accents ni majuscules (« faience » trouve « Faïence »), chaque mot tapé doit se trouver dans la
// désignation ou le code CFC ; les désignations qui commencent par le texte tapé viennent d'abord.

export type PrixPropose = { id: string; cfc: string | null; designation: string; unit: string | null; unitPrice: number };

const MAX_LIGNES = 5000;
const PAGE = 1000;

function plat(texte: string) {
  return texte.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr-CH").replace(/\s+/g, " ").trim();
}

/** Les meilleurs articles pour ce texte (au moins 2 caractères), `limite` au plus (1 à 20). Module pur. */
export function meilleursPrix(items: PrixPropose[], texte: string, limite = 8): PrixPropose[] {
  const cherche = plat(texte);
  if (cherche.length < 2) return [];
  const mots = cherche.split(" ");
  const n = Math.min(Math.max(Math.trunc(limite) || 8, 1), 20);
  return items
    .map((item) => ({ item, d: plat(item.designation), c: plat(item.cfc ?? "") }))
    .filter(({ d, c }) => mots.every((m) => d.includes(m) || c.startsWith(m)))
    .sort((a, b) => Number(b.d.startsWith(cherche)) - Number(a.d.startsWith(cherche)) || a.d.length - b.d.length || a.d.localeCompare(b.d, "fr-CH"))
    .slice(0, n)
    .map(({ item }) => item);
}

/** Articles de la bibliothèque de l'entreprise, lus avec la session de l'équipe (RLS), par pages ; jamais écrits. */
export async function lirePrixDeLEntreprise(supabase: SupabaseClient<Database>, companyId: string): Promise<PrixPropose[]> {
  const items: PrixPropose[] = [];
  for (let from = 0; from < MAX_LIGNES; from += PAGE) {
    const { data, error } = await supabase
      .from("price_items")
      .select("id, cfc, designation, unit, unit_price")
      .eq("company_id", companyId)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error || !data) break;
    items.push(...data.map((p) => ({ id: p.id, cfc: p.cfc, designation: p.designation, unit: p.unit, unitPrice: Number(p.unit_price) })));
    if (data.length < PAGE) break;
  }
  return items;
}
