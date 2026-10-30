import { MapPinOff, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Panel } from "@/components/ui/panel";
import { addDays } from "@/documents/status";
import { requireUser } from "@/lib/auth";
import { projectHeading, todayZurich } from "@/lib/format";
import { CANTON_CODES, CANTONS } from "@/lib/referentiels";
import { lv95ToWgs84 } from "@/lib/swiss-coords";
import { PageHeader } from "../page-header";
import { MapFilters } from "./map-filters";
import { MapLoader } from "./map-loader";
import type { MapBase, MapProject } from "./types";

const KINDS = [
  { code: "enquete", label: "Mises à l'enquête" },
  { code: "appel_offres", label: "Appels d'offres" },
] as const;

const PERIODS = [7, 30, 90] as const;
const DEFAULT_PERIOD = 30;
const LONGEST_PERIOD = PERIODS[PERIODS.length - 1];
// Plafonds : la page reste légère (tableau compact de quelques centaines de Ko au plus).
const MAX_MATCHES = 1000;
const MAX_PROJECTS = 3000;
const PAGE = 1000;
const CHUNK = 200;

const PROJECT_FIELDS = "id, title, nature, description, commune, canton, kind, lat, lon, project_analyses(summary)";

type Filters = { entreprise?: string; type?: string; canton?: string; periode?: string; tous?: string };
type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
type Row = {
  id: string;
  title: string | null;
  nature: string | null;
  description: string | null;
  commune: string | null;
  canton: string;
  kind: string;
  lat: number | null;
  lon: number | null;
  project_analyses: { summary: string | null } | { summary: string | null }[] | null;
};

function filterHref(current: Filters, change: Filters) {
  const params = new URLSearchParams();
  const next = { ...current, ...change };
  for (const key of ["entreprise", "tous", "type", "canton", "periode"] as const) {
    if (next[key]) params.set(key, next[key]);
  }
  const query = params.toString();
  return query ? `/carte?${query}` : "/carte";
}

const round = (value: number) => Math.round(value * 1e5) / 1e5;

function toMapProject(row: Row, score: number | null): MapProject | null {
  if (row.lat == null || row.lon == null) return null;
  const title = projectHeading(row).trim();
  return [
    row.id,
    title.length > 120 ? `${title.slice(0, 119)}…` : title,
    row.commune,
    row.canton,
    row.kind,
    round(row.lat),
    round(row.lon),
    score,
  ];
}

/** Projets pertinents pour une entreprise (rayon appliqué par la vue), lus par paquets de 200 identifiants. */
async function loadCompanyProjects(
  supabase: Supabase,
  companyId: string,
  { since, minScore, canton, kind }: { since: string; minScore: number; canton?: string; kind?: string },
) {
  let query = supabase
    .from("project_matches")
    .select("project_id, score", { count: "exact" })
    .eq("company_id", companyId)
    .gte("score", minScore)
    .gte("published_on", since)
    .order("published_on", { ascending: false, nullsFirst: false })
    .limit(MAX_MATCHES);
  if (canton) query = query.eq("canton", canton);
  if (kind) query = query.eq("kind", kind);
  const { data: matches, count } = await query;

  const scores = new Map((matches ?? []).filter((m) => m.project_id).map((m) => [m.project_id!, m.score]));
  const ids = [...scores.keys()];
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
  const results = await Promise.all(chunks.map((chunk) => supabase.from("projects").select(PROJECT_FIELDS).in("id", chunk)));
  const rows = new Map(results.flatMap((r) => (r.data ?? []) as Row[]).map((r) => [r.id, r]));

  const projects: MapProject[] = [];
  let withoutPosition = 0;
  for (const id of ids) {
    const row = rows.get(id);
    const item = row ? toMapProject(row, scores.get(id) ?? null) : null;
    if (item) projects.push(item);
    else withoutPosition++;
  }
  return { projects, withoutPosition, total: count ?? ids.length };
}

/** Tous les projets récents situés, page par page (1000 lignes au plus par requête). */
async function loadAllProjects(supabase: Supabase, { since, canton, kind }: { since: string; canton?: string; kind?: string }) {
  const pageQuery = (from: number) => {
    let query = supabase
      .from("projects")
      .select(PROJECT_FIELDS, { count: from === 0 ? "exact" : undefined })
      .gte("published_on", since)
      .not("lat", "is", null);
    if (canton) query = query.eq("canton", canton);
    if (kind) query = query.eq("kind", kind);
    return query.order("published_on", { ascending: false }).order("id").range(from, from + PAGE - 1);
  };
  let missingQuery = supabase.from("projects").select("id", { count: "exact", head: true }).gte("published_on", since).is("lat", null);
  if (canton) missingQuery = missingQuery.eq("canton", canton);
  if (kind) missingQuery = missingQuery.eq("kind", kind);

  const projects: MapProject[] = [];
  let located = 0;
  for (let from = 0; from < MAX_PROJECTS; from += PAGE) {
    const { data, count } = await pageQuery(from);
    if (from === 0) located = count ?? 0;
    for (const row of (data ?? []) as Row[]) {
      const item = toMapProject(row, null);
      if (item) projects.push(item);
    }
    if (!data || data.length < PAGE) break;
  }
  const { count: withoutPosition } = await missingQuery;
  return { projects, withoutPosition: withoutPosition ?? 0, total: Math.max(located, projects.length) + (withoutPosition ?? 0) };
}

export default async function MapPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const filters = await searchParams;
  const { supabase } = await requireUser();

  const days = PERIODS.find((p) => String(p) === filters.periode) ?? DEFAULT_PERIOD;
  const since = addDays(todayZurich(), -days);
  const canton = filters.canton && CANTON_CODES.includes(filters.canton) ? filters.canton : undefined;
  const kind = KINDS.some((k) => k.code === filters.type) ? filters.type : undefined;

  const { data: companies } = await supabase
    .from("companies")
    .select("id, name, base_locality, base_label, base_east, base_north, radius_km")
    .eq("is_active", true)
    .order("name");
  const company = companies?.find((c) => c.id === filters.entreprise);

  const { projects, withoutPosition, total } = company
    ? await loadCompanyProjects(supabase, company.id, { since, minScore: filters.tous ? 1 : 2, canton, kind })
    : await loadAllProjects(supabase, { since, canton, kind });

  const position = company?.base_east != null && company.base_north != null ? lv95ToWgs84(company.base_east, company.base_north) : null;
  const base: MapBase | null =
    company && position
      ? { ...position, label: company.base_label ?? company.base_locality ?? company.name, radiusKm: company.radius_km }
      : null;
  const shown = projects.length;
  const plural = shown > 1 ? "s" : "";
  const kindLabel = KINDS.find((k) => k.code === kind)?.label;
  const cantonLabel = CANTONS.find((c) => c.code === canton)?.label;
  const activeFilters = [company, kind, canton, days !== DEFAULT_PERIOD ? days : null].filter(Boolean).length;
  // Téléphone : les filtres actifs en une phrase au-dessus de la carte.
  const filterSentence = [
    company?.name ?? "Toutes les entreprises",
    kindLabel?.toLowerCase() ?? "tous les types",
    cantonLabel ?? "tous les cantons",
    `publiés depuis ${days} jours`,
  ].join(", ");

  return (
    <div className="space-y-6 lg:space-y-8">
      <PageHeader
        title="Carte des projets"
        description={[
          `${shown.toLocaleString("fr-CH")} projet${plural}`,
          company && `pertinent${plural} pour ${company.name}`,
          `publié${plural} ces ${days} derniers jours.`,
        ]
          .filter(Boolean)
          .join(" ")}
      />

      {/* Téléphone et tablette : un bouton « Filtres » et une phrase ; la carte reste sur le premier écran. */}
      <div className="flex items-center gap-3 lg:hidden">
        <MapFilters
          values={{ entreprise: company?.id ?? "", type: kind ?? "", canton: canton ?? "", periode: String(days), tous: Boolean(filters.tous) }}
          activeCount={activeFilters}
          defaultPeriod={String(DEFAULT_PERIOD)}
          companies={(companies ?? []).map((c) => ({ value: c.id, label: c.name }))}
          kinds={KINDS.map((k) => ({ value: k.code, label: k.label }))}
          cantons={CANTONS.map((c) => ({ value: c.code, label: c.label }))}
          periods={PERIODS.map((p) => ({ value: String(p), label: `${p} jours` }))}
        />
        <p className="min-w-0 text-small text-muted">{filterSentence}.</p>
      </div>

      <div className="space-y-3 max-lg:hidden">
        <FilterTabs
          label="Filtrer par entreprise"
          tabs={[
            { href: filterHref(filters, { entreprise: undefined, tous: undefined }), label: "Toutes les entreprises", active: !company },
            ...(companies ?? []).map((c) => ({ href: filterHref(filters, { entreprise: c.id }), label: c.name, active: company?.id === c.id })),
          ]}
        />
        {/* Ordinateur : type, canton et période sur une rangée. */}
        <div className="flex flex-row flex-wrap gap-x-10 gap-y-3">
          <FilterTabs
            label="Filtrer par type"
            tabs={[
              { href: filterHref(filters, { type: undefined }), label: "Tous les types", active: !kind },
              ...KINDS.map((k) => ({ href: filterHref(filters, { type: k.code }), label: k.label, active: kind === k.code })),
            ]}
          />
          <FilterTabs
            label="Filtrer par canton"
            tabs={[
              { href: filterHref(filters, { canton: undefined }), label: "Tous les cantons", active: !canton },
              ...CANTONS.map((c) => ({ href: filterHref(filters, { canton: c.code }), label: c.label, active: canton === c.code })),
            ]}
          />
          <div className="flex items-end gap-3">
            <span className="pb-2.5 text-small text-muted" aria-hidden>
              Publiés depuis
            </span>
            <FilterTabs
              label="Publiés depuis"
              tabs={PERIODS.map((p) => ({
                href: filterHref(filters, { periode: p === DEFAULT_PERIOD ? undefined : String(p) }),
                label: `${p} jours`,
                active: p === days,
              }))}
            />
          </div>
        </div>
      </div>

      {company && (
        <p className="-mt-3 lg:-mt-5">
          <Link
            href={filterHref(filters, { tous: filters.tous ? undefined : "1" })}
            className="inline-flex h-10 items-center text-small font-medium text-accent hover:underline pointer-fine:lg:h-8"
          >
            {filters.tous ? "Masquer les projets seulement « possibles »" : "Afficher aussi les projets « possibles »"}
          </Link>
        </p>
      )}

      {company && !base && company.radius_km ? (
        <p className="flex items-start gap-2.5 rounded-row bg-warning-soft px-4 py-3 text-small text-warning">
          <TriangleAlert className="mt-px size-4" aria-hidden />
          <span>
            Rayon de {company.radius_km} km non appliqué : la localité de base est absente ou introuvable.{" "}
            <Link href={`/entreprises/${company.id}`} className="font-medium underline">
              Compléter la fiche
            </Link>
          </span>
        </p>
      ) : null}

      <div className="space-y-3">
        {shown === 0 ? (
          <Panel>
            <EmptyState
              icon={<MapPinOff aria-hidden />}
              title="Aucun projet situé pour ces filtres"
              action={
                <>
                  {kind === "appel_offres" && (
                    // Mêmes filtres dans la liste (sans la période, que la liste n'a pas).
                    <ButtonLink href={filterHref(filters, { periode: undefined }).replace(/^\/carte/, "/projets")} size="sm">
                      Voir la liste des projets
                    </ButtonLink>
                  )}
                  {kind !== "appel_offres" && days < LONGEST_PERIOD && (
                    <ButtonLink href={filterHref(filters, { periode: String(LONGEST_PERIOD) })} size="sm">
                      Élargir à {LONGEST_PERIOD} jours
                    </ButtonLink>
                  )}
                  {canton && (
                    <ButtonLink href={filterHref(filters, { canton: undefined })} size="sm">
                      Voir tous les cantons
                    </ButtonLink>
                  )}
                  {company && !filters.tous && kind !== "appel_offres" && (
                    <ButtonLink href={filterHref(filters, { tous: "1" })} size="sm">
                      Afficher les projets « possibles »
                    </ButtonLink>
                  )}
                </>
              }
            >
              {kind === "appel_offres"
                ? "Les appels d'offres simap n'ont pas de position : retrouvez-les dans la liste des projets."
                : "Aucun projet de cette sélection n'a de position sur la période choisie : élargissez la période ou retirez un filtre."}
            </EmptyState>
          </Panel>
        ) : (
          <MapLoader projects={projects} base={base} />
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-muted">
          {shown > 0 && (
            <>
              <span className="inline-flex items-center gap-2">
                <span className="size-3 rounded-full bg-accent" aria-hidden />
                Mise à l&apos;enquête
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="size-3 rounded-full border-2 border-accent bg-surface" aria-hidden />
                Appel d&apos;offres
              </span>
              {company && (
                <span className="inline-flex items-center gap-2">
                  <span className="size-4 rounded-full bg-accent" aria-hidden />
                  Grand point : très pertinent
                </span>
              )}
            </>
          )}
          {base && (
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className="size-3 shrink-0 rounded-full border-2 border-surface bg-fg ring-1 ring-line-strong" aria-hidden />
              <span className="min-w-0">
                Base : <span className="text-fg-2">{base.label}</span>, {base.radiusKm ? `rayon de ${base.radiusKm} km à vol d'oiseau` : "sans rayon"}
              </span>
            </span>
          )}
        </div>
      </div>

      <footer className="space-y-1 text-small text-muted">
        {withoutPosition > 0 && (
          <p>
            {withoutPosition.toLocaleString("fr-CH")} projet{withoutPosition > 1 ? "s" : ""} sans coordonnées (appels
            d&apos;offres simap) non affiché{withoutPosition > 1 ? "s" : ""}.
          </p>
        )}
        {total > shown + withoutPosition && (
          <p>
            Seuls les {(shown + withoutPosition).toLocaleString("fr-CH")} plus récents sur {total.toLocaleString("fr-CH")} sont pris
            en compte : réduisez la période ou ajoutez un filtre.
          </p>
        )}
        <p>Fond de carte : © swisstopo. Positions des localités : geo.admin.ch (swisstopo).</p>
      </footer>
    </div>
  );
}
