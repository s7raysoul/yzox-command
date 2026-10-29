import Link from "next/link";
import type { Analysis } from "@/analysis/prompt";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import { officialReference } from "@/lib/references";
import { CANTONS, CFC_LABELS, SOURCE_SHORT_LABELS } from "@/lib/referentiels";
import { PageHeader } from "../page-header";

const KINDS = [
  { code: "enquete", label: "Mises à l'enquête" },
  { code: "appel_offres", label: "Appels d'offres" },
] as const;

const SCORE_LABELS: Record<number, { label: string; className: string }> = {
  3: { label: "Très pertinent", className: "bg-success text-on-solid" },
  2: { label: "Pertinent", className: "bg-success-soft text-success" },
  1: { label: "Possible", className: "bg-surface-2 text-muted" },
};

const PROJECT_FIELDS =
  "id, source, source_ref, simap_number:raw->search->>projectNumber, kind, canton, commune, title, nature, description, architect, contracting_authority, published_on, inquiry_end, offer_deadline, official_url, project_analyses(summary, trades, is_relevant_work, error)";

type Filters = { canton?: string; type?: string; entreprise?: string; tous?: string };
type Match = { score: number; reason: string | null; priority: boolean };

function filterHref(current: Filters, change: Filters) {
  const params = new URLSearchParams();
  const next = { ...current, ...change };
  for (const key of ["entreprise", "tous", "type", "canton"] as const) {
    if (next[key]) params.set(key, next[key]);
  }
  const query = params.toString();
  return query ? `/projets?${query}` : "/projets";
}

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const filters = await searchParams;
  const { supabase } = await requireUser();

  const { data: companies } = await supabase.from("companies").select("id, name").eq("is_active", true).order("name");
  const company = companies?.find((c) => c.id === filters.entreprise);

  // Avec une entreprise choisie : on part des correspondances calculées en base (rayon appliqué),
  // communes prioritaires d'abord puis par date.
  const matches = new Map<string, Match>();
  let count: number | null = null;
  let projectQuery = supabase.from("projects").select(PROJECT_FIELDS, { count: company ? undefined : "exact" });

  if (company) {
    let matchQuery = supabase
      .from("project_matches")
      .select("project_id, score, reason, priority", { count: "exact" })
      .eq("company_id", company.id)
      .gte("score", filters.tous ? 1 : 2)
      .order("priority", { ascending: false })
      .order("published_on", { ascending: false, nullsFirst: false })
      .limit(100);
    if (filters.canton) matchQuery = matchQuery.eq("canton", filters.canton);
    if (filters.type) matchQuery = matchQuery.eq("kind", filters.type);
    const { data, count: matchCount } = await matchQuery;
    for (const m of data ?? []) {
      if (m.project_id && m.score != null) {
        matches.set(m.project_id, { score: m.score, reason: m.reason, priority: m.priority === true });
      }
    }
    count = matchCount;
    projectQuery = projectQuery.in("id", [...matches.keys()]);
  } else {
    if (filters.canton) projectQuery = projectQuery.eq("canton", filters.canton);
    if (filters.type) projectQuery = projectQuery.eq("kind", filters.type);
  }

  const { data: rows, count: projectCount } = await projectQuery
    .order("published_on", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(100);
  count ??= projectCount;
  // Tri stable : les communes prioritaires restent en tête, chaque groupe gardant l'ordre par date.
  const projects = rows && company
    ? [...rows].sort((a, b) => Number(matches.get(b.id)?.priority ?? false) - Number(matches.get(a.id)?.priority ?? false))
    : rows;
  const hasPriority = [...matches.values()].some((m) => m.priority);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={company ? "Projets pertinents" : "Tous les projets"}
        title={company ? company.name : "Projets"}
        description={
          count != null && count > 0
            ? count > 100
              ? `Les 100 ${hasPriority ? "premiers (communes prioritaires d'abord)" : "plus récents"} sur ${count.toLocaleString("fr-CH")}`
              : `${count} projet${count > 1 ? "s" : ""}`
            : undefined
        }
      />

      <div className="space-y-2">
        <nav className="flex flex-wrap gap-2" aria-label="Filtrer par entreprise">
          <FilterChip href={filterHref(filters, { entreprise: undefined, tous: undefined })} active={!company}>
            Toutes les entreprises
          </FilterChip>
          {companies?.map((c) => (
            <FilterChip key={c.id} href={filterHref(filters, { entreprise: c.id })} active={company?.id === c.id}>
              {c.name}
            </FilterChip>
          ))}
        </nav>
        <nav className="flex flex-wrap gap-2" aria-label="Filtrer par type">
          <FilterChip href={filterHref(filters, { type: undefined })} active={!filters.type}>
            Tous les types
          </FilterChip>
          {KINDS.map((k) => (
            <FilterChip key={k.code} href={filterHref(filters, { type: k.code })} active={filters.type === k.code}>
              {k.label}
            </FilterChip>
          ))}
        </nav>
        <nav className="flex flex-wrap gap-2" aria-label="Filtrer par canton">
          <FilterChip href={filterHref(filters, { canton: undefined })} active={!filters.canton}>
            Tous les cantons
          </FilterChip>
          {CANTONS.map((c) => (
            <FilterChip key={c.code} href={filterHref(filters, { canton: c.code })} active={filters.canton === c.code}>
              {c.label}
            </FilterChip>
          ))}
        </nav>
        {company && (
          <p className="pt-1 text-sm">
            <Link
              href={filterHref(filters, { tous: filters.tous ? undefined : "1" })}
              className="font-medium text-accent hover:underline"
            >
              {filters.tous ? "Masquer les projets seulement « possibles »" : "Afficher aussi les projets « possibles »"}
            </Link>
          </p>
        )}
      </div>

      {projects && projects.length > 0 ? (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {projects.map((p) => {
            const analysis = (Array.isArray(p.project_analyses) ? p.project_analyses[0] : p.project_analyses) ?? null;
            const trades = ((analysis?.trades ?? []) as Analysis["trades"]).filter((t) => t.confidence !== "faible");
            const heading = p.title ?? analysis?.summary ?? p.description ?? p.nature ?? "Projet sans titre";
            const detail = p.title ? analysis?.summary : analysis?.summary ? p.description : null;
            const contact = p.kind === "appel_offres" ? p.contracting_authority : p.architect;
            const reference = officialReference(p);
            const match = matches.get(p.id);
            const score = match ? SCORE_LABELS[match.score] : null;

            return (
              <li key={p.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <div className="min-w-0 space-y-1">
                  {score && (
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${score.className}`}>{score.label}</span>
                      {match?.priority && (
                        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">Commune prioritaire</span>
                      )}
                      {match?.reason && <span className="text-muted">{match.reason}</span>}
                    </p>
                  )}
                  <Link href={`/projets/${p.id}`} className="line-clamp-2 font-medium hover:text-accent hover:underline">
                    {heading}
                  </Link>
                  {detail && <p className="line-clamp-2 text-sm text-muted">{detail}</p>}
                  <p className="text-sm text-muted">
                    {[
                      p.commune,
                      p.canton,
                      p.kind === "appel_offres" ? "Appel d'offres" : "Mise à l'enquête",
                      SOURCE_SHORT_LABELS[p.source],
                      reference && `${reference.label} ${reference.value}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {contact && (
                    <p className="text-sm text-fg-2">
                      {p.kind === "appel_offres" ? "Adjudicateur" : "Architecte"} : {contact}
                    </p>
                  )}
                  {(trades.length > 0 || analysis?.is_relevant_work === false) && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {analysis?.is_relevant_work === false && (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">Hors corps de métier</span>
                      )}
                      {trades.map((t) => (
                        <span
                          key={t.cfc}
                          title={t.reason}
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            t.confidence === "haute" ? "bg-accent/20 text-accent" : "bg-accent-soft text-accent"
                          }`}
                        >
                          {CFC_LABELS[t.cfc] ?? `CFC ${t.cfc}`}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm sm:flex-col sm:items-end">
                  {p.published_on && <span className="text-muted">Publié le {formatDate(p.published_on)}</span>}
                  {p.offer_deadline && (
                    <span className="font-medium text-fg-2">Offres jusqu&apos;au {formatDateTime(p.offer_deadline)}</span>
                  )}
                  {!p.offer_deadline && p.inquiry_end && (
                    <span className="text-fg-2">Fin d&apos;enquête le {formatDate(p.inquiry_end)}</span>
                  )}
                  {p.official_url && (
                    <a href={p.official_url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                      Source officielle
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center">
          <p className="font-medium text-fg-2">Aucun projet pour ces critères</p>
          <p className="mt-1 text-sm text-muted">
            {company
              ? "Les projets apparaissent ici une fois analysés par l'IA. Vérifiez aussi les métiers et cantons de l'entreprise."
              : "Lancez une collecte depuis le tableau de bord ou modifiez les filtres."}
          </p>
        </div>
      )}

      <footer className="space-y-1 text-xs text-muted">
        <p>Sources : simap.ch — Ceci n&apos;est pas une publication officielle ; les données de simap.ch font foi.</p>
        <p>Vaud : données CAMAC, État de Vaud. Genève : Données SITG. Communes : geo.admin.ch (swisstopo).</p>
        <p>Résumés et métiers proposés par l&apos;IA : à vérifier sur la source officielle.</p>
      </footer>
    </div>
  );
}

function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-full border px-3 py-1 text-sm ${
        active ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-fg-2 hover:border-muted"
      }`}
    >
      {children}
    </Link>
  );
}
