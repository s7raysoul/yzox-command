"use server";

import { requireUser } from "@/lib/auth";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";

/**
 * Le titre d'un chantier de la carte, lu à l'ouverture de sa bulle (map_points ne rend pas les titres : la page reste légère
 * avec des milliers de points). null : chantier inconnu ou lecture manquée (la bulle garde sa sorte et sa commune).
 */
export async function titreChantier(id: string): Promise<string | null> {
  if (typeof id !== "string" || !UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("projects").select("title, description, nature, commune, project_analyses(summary)").eq("id", id).maybeSingle();
  if (error || !data) return null;
  return displayHeading(data, { max: 140 });
}
