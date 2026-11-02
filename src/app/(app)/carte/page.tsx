import { MapPinOff, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Panel } from "@/components/ui/panel";
import { addDays } from "@/documents/status";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { CANTON_CODES, CANTONS } from "@/lib/referentiels";
import { displayHeading } from "@/lib/sentence-case";
import { lv95ToWgs84 } from "@/lib/swiss-coords";
import { UUID_RE } from "@/lib/validation";
import { cantonMarks, communeMarks, toTuple, topCommunes, type AreaMark, type MapPoint } from "@/map/territory";
import { PageHeader } from "../page-header";
import { MapFilters } from "./map-filters";
import { MapLoader } from "./map-loader";
import { TopCommunes } from "./top-communes";
import type { MapBase, MapFocus } from "./types";

export const metadata: Metadata = { title: "Carte" };

const KINDS = [
  { code: "enquete", label: "Mises à l'enquête" },
  { code: "appel_offres", label: "Appels d'offres" },
] as const;

const PERIODS = [7, 30, 90] as const;
const DEFAULT_PERIOD = 30;
const LONGEST_PERIOD = PERIODS[PERIODS.length - 1];
// Plafond de map_points : la page reste légère (tuples de quelques centaines de Ko au plus). PostgREST rend 1000 lignes
// au plus par requête (max_rows) : les points sont lus par pages de 1000, dans l'ordre stable de la fonction.
const MAX_POINTS = 3000;
const PAGE = 1000;

type SearchParams = Record<string, string | string[] | undefined>;
type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
type PointArgs = { p_since: string; p_min_score: number; p_canton?: string; p_kind?: string; p_limit: number; p_company?: string };
type Filters = { entreprise?: string; type?: string; canton?: string; periode?: string; tous?: string };

function first(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

function filterHref(current: Filters, change: Filters) {
  const params = new URLSearchParams();
  const next = { ...current, ...change };
  for (const key of ["entreprise", "tous", "type", "canton", "periode"] as const) {
    if (next[key]) params.set(key, next[key]);
  }
  const query = params.toString();
  return query ? `/carte?${query}` : "/carte";
}

/** Tous les points de map_points, page après page (une page pleine en appelle une autre), jusqu'à MAX_POINTS. */
async function loadPoints(supabase: Supabase, args: PointArgs) {
  const rows = [];
  for (let from = 0; from < MAX_POINTS; from += PAGE) {
    const { data, error } = await supabase.rpc("map_points", args).range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return { data: rows, error: null };
}

const round = (value: number) => Math.round(value * 1e5) / 1e5;
const roundMark = (mark: AreaMark): AreaMark => ({ ...mark, lat: round(mark.lat), lon: round(mark.lon) });

export default async function MapPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const { supabase } = await requireUser();
  const today = todayZurich();

  const rawCompany = first(params.entreprise);
  const companyId = rawCompany && UUID_RE.test(rawCompany) ? rawCompany.toLowerCase() : undefined;
  const rawAround = first(params.autour);
  const aroundId = rawAround && UUID_RE.test(rawAround) ? rawAround : undefined;
  // Autour d'un projet : la période passe à 30 jours (« Autour, ce mois-ci » de la fiche du lieu).
  const days = aroundId ? DEFAULT_PERIOD : (PERIODS.find((p) => String(p) === first(params.periode)) ?? DEFAULT_PERIOD);
  const since = addDays(today, -days);
  const rawCanton = first(params.canton);
  const canton = rawCanton && CANTON_CODES.includes(rawCanton) ? rawCanton : undefined;
  const rawKind = first(params.type);
  const kind = KINDS.some((k) => k.code === rawKind) ? rawKind : undefined;
  const withPossible = Boolean(first(params.tous));
  const minScore = withPossible ? 1 : 2;

  const pointArgs: PointArgs = { p_since: since, p_min_score: minScore, p_canton: canton, p_kind: kind, p_limit: MAX_POINTS };
  // L'entreprise n'est retenue que si elle est dans la liste lue (lue en même temps que les points, relus sans elle sinon).
  const [companiesResult, pointsWithCompany, aroundResult] = await Promise.all([
    supabase.from("companies").select("id, name, base_locality, base_label, base_east, base_north, radius_km").eq("is_active", true).order("name"),
    loadPoints(supabase, { ...pointArgs, p_company: companyId }),
    aroundId ? supabase.from("projects").select("id, lat, lon").eq("id", aroundId).maybeSingle() : Promise.resolve(null),
  ]);
  if (companiesResult.error) throw new Error(`Lecture des entreprises impossible : ${companiesResult.error.message}`);
  const companies = companiesResult.data ?? [];
  const company = companyId ? companies.find((c) => c.id === companyId) : undefined;
  const pointsResult = companyId && !company ? await loadPoints(supabase, pointArgs) : pointsWithCompany;
  if (pointsResult.error) throw new Error(`Lecture de la carte impossible : ${pointsResult.error.message}`);

  // Projets sans coordonnées (appels d'offres simap), comptés comme avant : publiés sur la période, mêmes filtres.
  let missing;
  if (company) {
    let query = supabase
      .from("project_matches")
      .select("project_id", { count: "exact", head: true })
      .eq("company_id", company.id)
      .gte("score", minScore)
      .gte("published_on", since);
    if (canton) query = query.eq("canton", canton);
    if (kind) query = query.eq("kind", kind);
    missing = await query;
  } else {
    let query = supabase.from("projects").select("id", { count: "exact", head: true }).gte("published_on", since).is("lat", null);
    if (canton) query = query.eq("canton", canton);
    if (kind) query = query.eq("kind", kind);
    missing = await query;
  }

  const points: MapPoint[] = (pointsResult.data ?? []).map((row) => ({
    id: row.id,
    heading: displayHeading({ title: row.heading, description: null, nature: null, commune: row.commune }, { max: 120 }),
    commune: row.commune,
    canton: row.canton,
    kind: row.kind,
    lat: round(row.lat),
    lon: round(row.lon),
    score: row.score ?? null,
    windowEnd: row.window_end ?? null,
  }));
  const shown = points.length;
  // Avec une entreprise, le décompte compte toutes ses correspondances : celles sans position sont la différence.
  const withoutPosition = company ? Math.max(0, (missing.count ?? 0) - shown) : (missing.count ?? 0);
  const truncated = shown >= MAX_POINTS;
  const communes = communeMarks(points, today).map(roundMark);
  const cantons = cantonMarks(points, today).map(roundMark);
  const active = topCommunes(communes);

  const around = aroundResult?.data;
  const focus: MapFocus | null = around?.lat != null && around.lon != null ? { lat: around.lat, lon: around.lon } : null;

  const filters: Filters = { entreprise: company?.id, type: kind, canton, periode: days === DEFAULT_PERIOD ? undefined : String(days), tous: withPossible ? "1" : undefined };
  const position = company?.base_east != null && company.base_north != null ? lv95ToWgs84(company.base_east, company.base_north) : null;
  const base: MapBase | null =
    company && position
      ? { ...position, label: company.base_label ?? company.base_locality ?? company.name, radiusKm: company.radius_km }
      : null;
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
        description={[`${formatCount(shown)} projet${plural}`, company && `pertinent${plural} pour ${company.name}`, `publié${plural} ces ${days} derniers jours.`]
          .filter(Boolean)
          .join(" ")}
      />

      {/* Téléphone et tablette : un bouton « Filtres » et une phrase ; la carte reste sur le premier écran. */}
      <div className="flex items-center gap-3 lg:hidden">
        <MapFilters
          values={{ entreprise: company?.id ?? "", type: kind ?? "", canton: canton ?? "", periode: String(days), tous: withPossible }}
          activeCount={activeFilters}
          defaultPeriod={String(DEFAULT_PERIOD)}
          companies={companies.map((c) => ({ value: c.id, label: c.name }))}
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
            ...companies.map((c) => ({ href: filterHref(filters, { entreprise: c.id }), label: c.name, active: company?.id === c.id })),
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
            href={filterHref(filters, { tous: withPossible ? undefined : "1" })}
            className="inline-flex h-(--control-h) items-center text-small font-medium text-accent hover:underline pointer-fine:lg:h-8"
          >
            {withPossible ? "Masquer les projets seulement « possibles »" : "Afficher aussi les projets « possibles »"}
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

      {aroundId && !focus && (
        <p className="flex items-start gap-2.5 rounded-row bg-surface-2 px-4 py-3 text-small text-fg-2">
          <MapPinOff className="mt-px size-4 shrink-0 text-muted" aria-hidden />
          Ce projet n&apos;a pas de position publiée.
        </p>
      )}

      {shown === 0 ? (
        <Panel>
          <EmptyState
            icon={<MapPinOff aria-hidden />}
            title="Aucun projet situé pour ces filtres"
            action={
              <>
                {kind === "appel_offres" && (
                  // Mêmes filtres dans la liste (sans la période, que la liste n'a pas) ; « possibles » : la vue « Tous ».
                  <ButtonLink
                    href={`/projets?${new URLSearchParams(
                      Object.entries({ vue: withPossible ? "tous" : undefined, entreprise: company?.id, type: kind, canton }).filter(
                        (entry): entry is [string, string] => Boolean(entry[1]),
                      ),
                    ).toString()}`}
                    size="sm"
                  >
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
                {company && !withPossible && kind !== "appel_offres" && (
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
        // Ordinateur : la carte et, à droite, les communes les plus actives ; une colonne de plus sous 1280 px, où trois
        // colonnes ne laisseraient que 150 px aux noms (« Collonge-Bellerive, GE »).
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
          <div className={active.length > 0 ? "min-w-0 lg:col-span-8 xl:col-span-9" : "min-w-0 lg:col-span-12"}>
            <MapLoader data={{ points: points.map(toTuple), communes, cantons }} base={base} focus={focus} today={today} days={days} />
          </div>
          <TopCommunes
            communes={active}
            days={days}
            filters={{ entreprise: company?.id, type: kind }}
            className="max-lg:hidden lg:col-span-4 lg:self-start xl:col-span-3"
          />
        </div>
      )}

      <footer className="space-y-1 text-small text-muted">
        {withoutPosition > 0 && (
          <p>
            {formatCount(withoutPosition)} projet{withoutPosition > 1 ? "s" : ""} sans coordonnées (appels d&apos;offres simap) non
            affiché{withoutPosition > 1 ? "s" : ""}.
          </p>
        )}
        {truncated && <p>Seuls les {formatCount(MAX_POINTS)} plus récents sont affichés : réduisez la période ou ajoutez un filtre.</p>}
        <p>Fond de carte : © swisstopo. Positions des localités : geo.admin.ch (swisstopo).</p>
      </footer>
    </div>
  );
}
