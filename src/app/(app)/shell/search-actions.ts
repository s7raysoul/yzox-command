"use server";

import { requireUser } from "@/lib/auth";
import { projectHeading } from "@/lib/format";
import { officialReference } from "@/lib/references";

/** reference : n° officiel affiché (« N° simap 46185 »), null s'il n'y en a pas. */
export type ProjectHit = { id: string; title: string; commune: string | null; canton: string; kind: string; reference: string | null; publishedOn: string | null };

const LIMIT = 8;

/** Recherche de projets pour la palette : titre, description, commune ou n° de dossier (dont n° simap et n° FAO vaudois). */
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
    .select("id, title, description, nature, commune, canton, kind, source, source_ref, published_on, simap_number:raw->search->>projectNumber, project_analyses(summary)")
    .or(
      [
        `title.ilike.%${term}%`,
        `description.ilike.%${term}%`,
        `commune.ilike.%${term}%`,
        `source_ref.ilike.%${term}%`,
        `raw->search->>projectNumber.ilike.%${term}%`,
        `raw->>NO_FAO.ilike.%${term}%`,
      ].join(","),
    )
    .order("published_on", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  if (error) throw new Error("La recherche a échoué. Réessayez.");

  return (data ?? []).map((p) => {
    const title = projectHeading(p).replace(/\s+/g, " ").trim();
    const official = officialReference(p);
    return {
      id: p.id,
      title: title.length > 140 ? `${title.slice(0, 139)}…` : title,
      commune: p.commune,
      canton: p.canton,
      kind: p.kind,
      reference: official ? `${official.label} ${official.value}` : null,
      publishedOn: p.published_on,
    };
  });
}
