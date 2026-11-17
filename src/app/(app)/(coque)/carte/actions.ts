"use server";

import { requireUser } from "@/lib/auth";
import { lireTitre } from "./titre";

/**
 * Le titre d'un chantier de la carte, lu à l'ouverture de sa bulle (map_points ne rend pas les titres : la page reste légère
 * avec des milliers de points). Par la session seulement (lireTitre) : null pour un chantier que ce compte ne peut pas voir.
 */
export async function titreChantier(id: string): Promise<string | null> {
  const { supabase } = await requireUser();
  return lireTitre(supabase, id);
}
