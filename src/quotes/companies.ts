import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export type QuoteCompanyChoice = { id: string; name: string; priced: boolean };

/** Entreprises proposées dans le formulaire « Nouveau devis » ; sans prix dans sa bibliothèque, une entreprise ne peut pas être choisie. */
export async function quoteCompanies(supabase: SupabaseClient<Database>): Promise<QuoteCompanyChoice[]> {
  const { data: companies } = await supabase.from("companies").select("id, name").order("name");
  // Un comptage par entreprise : elles sont peu nombreuses, la bibliothèque de chacune peut être longue.
  const counts = await Promise.all(
    (companies ?? []).map((c) => supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", c.id)),
  );
  return (companies ?? []).map((c, i) => ({ id: c.id, name: c.name, priced: Boolean(counts[i].count) }));
}
