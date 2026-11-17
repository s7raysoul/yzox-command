import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export const HORS_EQUIPE = "Réservé aux membres de l'équipe.";

type Session = Pick<SupabaseClient<Database>, "from">;

/**
 * Refus d'un compte connecté qui n'est pas (ou plus) membre de l'équipe, pour les actions qui écrivent par la clé de service
 * sans relire d'abord une ligne avec la session. Le profil est lu avec le client de la session : la règle d'accès de la base
 * (is_team_member) décide, comme pour toutes les tables. Rend HORS_EQUIPE, ou null si le compte est membre.
 */
export async function refusHorsEquipe(supabase: Session, userId: string): Promise<string | null> {
  const { data, error } = await supabase.from("profiles").select("id").eq("id", userId).maybeSingle();
  return !error && data ? null : HORS_EQUIPE;
}
