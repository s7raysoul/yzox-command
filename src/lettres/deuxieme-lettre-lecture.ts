import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { RelanceVue } from "./deuxieme-lettre";

// Les lectures d'écran de la deuxième lettre par la poste (la table relances_postales, migration 20261117330000) : lecture seule,
// avec la session de l'équipe (RLS). Tant que la base n'a pas la table, chaque lecture rend « rien » (null ou une liste vide) :
// l'écran ne casse pas, et le geste « Lui écrire une deuxième lettre » dit lui-même le refus de l'action.

type Client = SupabaseClient<Database>;
type Requete = {
  select: (c: string) => Requete;
  eq: (c: string, v: unknown) => Requete;
  order: (c: string, o: { ascending: boolean }) => Requete;
  limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
};
/** Le client, vu sans les types générés (la table n'y est pas encore). */
const brut = (c: Client) => c as unknown as { from: (t: string) => Requete };

/** Les relances par la poste d'une lettre (toutes, dans l'ordre) ; null si la lecture manque (base pas à jour, panne). */
export async function lireRelancesDeLaLettre(supabase: Client, draftId: string): Promise<RelanceVue[] | null> {
  try {
    const { data, error } = await brut(supabase)
      .from("relances_postales")
      .select("id, rang, statut, imprimee_le, postee_le, prochaine_relance_le")
      .eq("draft_id", draftId)
      .order("rang", { ascending: true })
      .limit(20);
    if (error) return null;
    return (data ?? []) as RelanceVue[];
  } catch {
    return null;
  }
}

/** Une deuxième lettre à poster, pour « Lettres à imprimer ». */
export type DeuxiemeAPoster = {
  id: string;
  rang: number;
  objet: string | null;
  texte: string;
  recipient_name: string | null;
  recipient_address: string | null;
  imprimee_le: string | null;
  draft: {
    project_id: string;
    company_id: string;
    companies: { name: string; short_name: string | null } | null;
    projects: { title: string | null; description: string | null; nature: string | null; commune: string | null; project_analyses: { summary: string | null } | { summary: string | null }[] | null } | null;
  } | null;
};

/**
 * Les deuxièmes lettres en préparation (pas encore postées), pour une entreprise ou toutes ; liste vide si la lecture manque.
 * L'entreprise se filtre ici (la table n'en porte pas : c'est celle de la lettre).
 */
export async function lireDeuxiemesAPoster(supabase: Client, entreprise: string | null, max: number): Promise<DeuxiemeAPoster[]> {
  try {
    const { data, error } = await brut(supabase)
      .from("relances_postales")
      .select(
        "id, rang, objet, texte, recipient_name, recipient_address, imprimee_le, draft:offer_drafts(project_id, company_id, companies(name, short_name), projects(title, description, nature, commune, project_analyses(summary)))",
      )
      .eq("statut", "preparation")
      .order("prepare_le", { ascending: true })
      .limit(max);
    if (error) return [];
    return ((data ?? []) as DeuxiemeAPoster[]).filter((r) => r.draft && (!entreprise || r.draft.company_id === entreprise));
  } catch {
    return [];
  }
}
