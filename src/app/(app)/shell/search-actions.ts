"use server";

import { getCompanyMarks } from "@/brand/company-marks";
import type { Material } from "@/brand/material";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { officialReference } from "@/lib/references";
import { displayHeading } from "@/lib/sentence-case";

/** reference : n° officiel affiché (« N° simap 46185 »), null s'il n'y en a pas. */
export type ProjectHit = { id: string; title: string; commune: string | null; canton: string; kind: string; reference: string | null; publishedOn: string | null };
/** « Lancy, GE : 36 chantiers, dont 27 pertinents ». */
export type CommuneHit = { commune: string; canton: string; projects: number; relevant: number };
/** « Devis n° 2026-001, MS Charpente », le titre dessous, le sceau de l'entreprise. */
export type QuoteHit = { id: string; companyId: string; number: string; title: string; company: string; letters: string; material: Material };
export type SearchResults = { projects: ProjectHit[]; communes: CommuneHit[]; quotes: QuoteHit[] };

const PROJECT_LIMIT = 8;
const COMMUNE_LIMIT = 3;
const QUOTE_LIMIT = 5;
const MAX_TERM = 80;
// N° de devis : « 2026 », « 2026-0 », « 2026-001 », ou au moins 3 chiffres (« 001 »).
const QUOTE_NUMBER_RE = /^\d{4}-?\d{0,3}$|^\d{3,}$/;

const EMPTY: SearchResults = { projects: [], communes: [], quotes: [] };

/**
 * Recherche de la palette, en parallèle : les projets (project_overview, vue « Tous » : titre, description, commune, n° de
 * dossier, n° simap, n° FAO et résumé de l'IA, mêmes résultats que /projets?q=…&vue=tous), les communes (search_communes)
 * et, si le texte ressemble à un n° de devis, les devis. « % » et « _ » sont pris au pied de la lettre par les fonctions.
 */
export async function searchEverything(query: string): Promise<SearchResults> {
  const { supabase } = await requireUser();
  const term = String(query ?? "")
    .slice(0, MAX_TERM)
    .replace(/\s+/g, " ")
    .trim();
  if (term.length < 2) return EMPTY;

  const quoteTerm = QUOTE_NUMBER_RE.test(term) ? term : null;
  const [overview, communes, quotes] = await Promise.all([
    supabase.rpc("project_overview", { p_today: todayZurich(), p_view: "tous", p_q: term, p_limit: PROJECT_LIMIT }),
    supabase.rpc("search_communes", { p_term: term, p_limit: COMMUNE_LIMIT }),
    quoteTerm
      ? supabase
          .from("quotes")
          .select("id, company_id, number, title")
          // Chiffres et trait d'union seulement (QUOTE_NUMBER_RE) : rien à échapper dans le motif.
          .ilike("number", `${quoteTerm}%`)
          .order("number", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(QUOTE_LIMIT)
      : null,
  ]);
  if (overview.error) throw new Error("La recherche a échoué. Réessayez.");
  if (communes.error) console.error("Palette : recherche des communes impossible", communes.error.message);
  if (quotes?.error) console.error("Palette : recherche des devis impossible", quotes.error.message);

  // Les projets trouvés, relus par leurs identifiants et remis dans l'ordre de la liste (du plus récent au plus ancien).
  const ids = ((overview.data as { items?: { id: string }[] } | null)?.items ?? []).map((item) => item.id);
  const [rows, marks] = await Promise.all([
    ids.length > 0
      ? supabase
          .from("projects")
          .select("id, title, description, nature, commune, canton, kind, source, source_ref, published_on, simap_number:raw->search->>projectNumber, project_analyses(summary)")
          .in("id", ids)
      : null,
    // Sceaux avec voisines (« FSC », « FSP ») : lus seulement quand des devis sont trouvés.
    quotes?.data?.length ? getCompanyMarks() : null,
  ]);
  if (rows?.error) throw new Error("La recherche a échoué. Réessayez.");
  const byId = new Map((rows?.data ?? []).map((p) => [p.id, p]));

  return {
    projects: ids.flatMap((id) => {
      const p = byId.get(id);
      if (!p) return [];
      const official = officialReference(p);
      return [
        {
          id: p.id,
          title: displayHeading(p, { max: 140 }),
          commune: p.commune?.trim() ?? null,
          canton: p.canton,
          kind: p.kind,
          reference: official ? `${official.label} ${official.value}` : null,
          publishedOn: p.published_on,
        },
      ];
    }),
    communes: (communes.data ?? []).map((c) => ({ commune: c.commune, canton: c.canton, projects: c.projects, relevant: c.relevant })),
    quotes: (quotes?.data ?? []).flatMap((q) => {
      const mark = marks?.get(q.company_id);
      if (!mark) return [];
      return [{ id: q.id, companyId: q.company_id, number: q.number, title: q.title, company: mark.short, letters: mark.letters, material: mark.material }];
    }),
  };
}
