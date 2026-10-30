"use server";

import { requireUser } from "@/lib/auth";

export type ProjectHit = { id: string; title: string; commune: string | null; canton: string; kind: string; reference: string; publishedOn: string | null };

const LIMIT = 8;

/** Recherche de projets pour la palette : titre, description, commune ou n° de dossier. */
export async function searchProjects(query: string): Promise<ProjectHit[]> {
  const { supabase } = await requireUser();
  // Caractères qui ont un sens dans un filtre PostgREST retirés de la recherche.
  const term = String(query ?? "")
    .slice(0, 80)
    .replace(/[%_,()*"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (term.length < 2) return [];

  const { data, error } = await supabase
    .from("projects")
    .select("id, title, description, nature, commune, canton, kind, source_ref, published_on")
    .or(`title.ilike.%${term}%,description.ilike.%${term}%,commune.ilike.%${term}%,source_ref.ilike.%${term}%`)
    .order("published_on", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  if (error) throw new Error("La recherche a échoué. Réessayez.");

  return (data ?? []).map((p) => {
    const title = (p.title ?? p.description ?? p.nature ?? "Projet sans titre").replace(/\s+/g, " ").trim();
    return {
      id: p.id,
      title: title.length > 140 ? `${title.slice(0, 139)}…` : title,
      commune: p.commune,
      canton: p.canton,
      kind: p.kind,
      reference: p.source_ref,
      publishedOn: p.published_on,
    };
  });
}
