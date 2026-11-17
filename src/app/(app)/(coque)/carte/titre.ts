import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";

/**
 * Le titre d'un chantier, lu avec le client de la session : la règle d'accès de la base (is_team_member sur projects et
 * project_analyses) décide, jamais la clé de service. Un identifiant mal formé ne fait aucune lecture ; un chantier invisible
 * pour ce compte, inconnu ou une lecture manquée rendent null (rien n'est deviné).
 */
export async function lireTitre(supabase: Pick<SupabaseClient<Database>, "from">, id: unknown): Promise<string | null> {
  if (typeof id !== "string" || !UUID_RE.test(id)) return null;
  const { data, error } = await supabase.from("projects").select("title, description, nature, commune, project_analyses(summary)").eq("id", id).maybeSingle();
  if (error || !data) return null;
  return displayHeading(data, { max: 140 });
}
