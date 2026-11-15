import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { tranches } from "@/app/(app)/_decisions/reprise-lecture";
import type { LigneChantier } from "./rail";

/**
 * L'entreprise de la lettre qui donne son étape à chaque ligne (son brouillon, ou l'entreprise signataire du message commun),
 * pour les lignes dont la lettre attend des coordonnées : la bannière des Gardés nomme l'entreprise dont la fiche manque
 * vraiment, jamais la première de la liste (company_ids est trié par identifiant). Lu par tranches de 100 ; une erreur est
 * journalisée, et la bannière ne nomme alors que les lignes d'une seule entreprise.
 */
export async function lireEntreprisesDesLettres(supabase: SupabaseClient<Database>, lignes: readonly LigneChantier[]): Promise<Record<string, string>> {
  const visees = lignes.filter((l) => l.lettre && l.lettre.manques.fiche > 0);
  const brouillons = visees.filter((l) => l.lettre!.sorte !== "message_commun").map((l) => l.lettre!.id);
  const messages = visees.filter((l) => l.lettre!.sorte === "message_commun").map((l) => l.lettre!.id);
  const parLettre: Record<string, string> = {};
  try {
    for (const t of tranches(brouillons)) {
      const { data, error } = await supabase.from("offer_drafts").select("id, company_id").in("id", t);
      if (error) throw error;
      for (const d of data ?? []) parLettre[d.id] = d.company_id;
    }
    for (const t of tranches(messages)) {
      const { data, error } = await supabase.from("project_contacts").select("id, lead_company_id").in("id", t);
      if (error) throw error;
      for (const m of data ?? []) if (m.lead_company_id) parLettre[m.id] = m.lead_company_id;
    }
  } catch (e) {
    console.error("Chantiers : entreprises des lettres illisibles", { code: (e as { code?: string }).code ?? null });
    return {};
  }
  return parLettre;
}
