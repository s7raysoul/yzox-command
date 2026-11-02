import { Search, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { companyMarksFrom } from "@/brand/company-marks-from";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { inputClass } from "@/components/ui/field";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { PageCartouche, type CartoucheCell } from "@/components/ui/page-cartouche";
import { Panel, listClass } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { analysisSummary, todayZurich } from "@/lib/format";
import { projectLinkFromList } from "@/lib/origins";
import { CANTON_CODES, CANTONS } from "@/lib/referentiels";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { communeKey } from "@/map/territory";
import { MoreRowsFocus, ProjectFilters } from "./project-filters";
import { ProjectRows, type ConcernedCompany, type ProjectRowItem } from "./project-rows";

export const metadata: Metadata = { title: "Projets" };

const VIEWS = [
  { code: "pertinents", label: "Pertinents" },
  { code: "ferment", label: "Ferment d'ici 7 jours" },
  { code: "nouveaux", label: "Collectés aujourd'hui" },
  { code: "tous", label: "Tous" },
] as const;
type View = (typeof VIEWS)[number]["code"];
const DEFAULT_VIEW: View = "pertinents";

const KINDS = [
  { code: "enquete", label: "Mises à l'enquête" },
  { code: "appel_offres", label: "Appels d'offres" },
] as const;

// Même bornes que src/lib/origins.ts (retour de la fiche vers la liste) et que project_overview (300 lignes au plus).
const PAGE = 30;
const MAX_ROWS = 300;
const MAX_TEXT = 80;
// Identifiants par requête : 100 UUID tiennent largement dans l'adresse d'une requête PostgREST.
const CHUNK = 100;

const PROJECT_FIELDS = "id, kind, canton, commune, title, nature, description, published_on, inquiry_end, offer_deadline, project_analyses(summary)";

type SearchParams = Record<string, string | string[] | undefined>;
/** État de la liste lu dans l'adresse, valeurs contrôlées (§ 3.11 : la fonction reçoit des valeurs sûres). */
type ListState = { vue?: View; entreprise?: string; type?: string; canton?: string; commune?: string; q?: string; n?: number };
type Overview = {
  counts: Record<View, number>;
  total: number;
  items: { id: string; best_score: number | null; window_end: string | null }[];
};

function first(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

/** n : 30, 60, 90… jusqu'à 300 ; toute autre valeur revient à 30 (comme cleanListQuery de src/lib/origins.ts). */
function pageSize(value: string | undefined) {
  const n = value && /^\d{1,3}$/.test(value) ? Number(value) : NaN;
  return n >= PAGE && n <= MAX_ROWS && n % PAGE === 0 ? n : PAGE;
}

/** Adresse de la liste : les filtres gardés, la vue par défaut et 30 lignes omises (une adresse courte se partage mieux). */
function listQuery(state: ListState) {
  const params = new URLSearchParams();
  if (state.vue && state.vue !== DEFAULT_VIEW) params.set("vue", state.vue);
  for (const key of ["entreprise", "type", "canton", "commune", "q"] as const) {
    const value = state[key];
    if (value) params.set(key, value);
  }
  if (state.n && state.n > PAGE) params.set("n", String(state.n));
  return params;
}

/** Lien vers la liste avec un changement ; un nouveau filtre repart des 30 premières lignes. */
function listHref(state: ListState, change: Partial<ListState>) {
  const query = listQuery({ ...state, n: undefined, ...change }).toString();
  return query ? `/projets?${query}` : "/projets";
}

function chunks<T>(items: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const { supabase } = await requireUser();
  const today = todayZurich();

  const rawView = first(params.vue);
  const view: View = VIEWS.some((v) => v.code === rawView) ? (rawView as View) : DEFAULT_VIEW;
  const rawCompany = first(params.entreprise);
  const companyId = rawCompany && UUID_RE.test(rawCompany) ? rawCompany.toLowerCase() : undefined;
  const rawCanton = first(params.canton);
  const canton = rawCanton && CANTON_CODES.includes(rawCanton) ? rawCanton : undefined;
  const rawKind = first(params.type);
  const kind = KINDS.some((k) => k.code === rawKind) ? rawKind : undefined;
  const commune = first(params.commune)?.slice(0, MAX_TEXT);
  const q = first(params.q)?.slice(0, MAX_TEXT);
  const n = pageSize(first(params.n));

  const overviewArgs = { p_today: today, p_view: view, p_canton: canton, p_kind: kind, p_commune: commune, p_q: q, p_limit: n };
  // L'entreprise n'est passée que si elle est dans la liste lue : lue en même temps que la liste, et la liste relue sans elle
  // si l'identifiant est inconnu (ignoré, comme en v3.2, au lieu d'une page vide).
  const [companiesResult, overviewWithCompany] = await Promise.all([
    supabase.from("companies").select("id, name, mark_letters, cfc_codes, communes, is_active").order("name"),
    supabase.rpc("project_overview", { ...overviewArgs, p_company: companyId }),
  ]);
  if (companiesResult.error) throw new Error(`Lecture des entreprises impossible : ${companiesResult.error.message}`);
  const allCompanies = companiesResult.data ?? [];
  const companies = allCompanies.filter((c) => c.is_active);
  const company = companyId ? companies.find((c) => c.id === companyId) : undefined;
  const overviewResult = companyId && !company ? await supabase.rpc("project_overview", overviewArgs) : overviewWithCompany;
  if (overviewResult.error) throw new Error(`Lecture des projets impossible : ${overviewResult.error.message}`);
  const overview = overviewResult.data as unknown as Overview;

  const ids = overview.items.map((item) => item.id);
  const [projectResults, matchResults] = await Promise.all([
    Promise.all(chunks(ids, CHUNK).map((chunk) => supabase.from("projects").select(PROJECT_FIELDS).in("id", chunk))),
    Promise.all(
      chunks(ids, CHUNK).map((chunk) => supabase.from("project_matches").select("project_id, company_id, score").in("project_id", chunk).gte("score", 1)),
    ),
  ]);
  const failed = [...projectResults, ...matchResults].find((r) => r.error)?.error;
  if (failed) throw new Error(`Lecture des projets impossible : ${failed.message}`);

  // Sceaux de toutes les entreprises (une inactive compte comme voisine), sans relire la table.
  const marks = companyMarksFrom(allCompanies);
  const rowsById = new Map(projectResults.flatMap((r) => r.data ?? []).map((p) => [p.id, p]));
  const concerned = new Map<string, ConcernedCompany[]>();
  for (const m of matchResults.flatMap((r) => r.data ?? [])) {
    const mark = m.project_id && m.company_id ? marks.get(m.company_id) : undefined;
    if (!mark || m.score == null) continue;
    const entry = { id: mark.id, short: mark.short, letters: mark.letters, material: mark.material, score: m.score };
    concerned.set(m.project_id!, [...(concerned.get(m.project_id!) ?? []), entry]);
  }

  const state: ListState = { vue: view, entreprise: company?.id, type: kind, canton, commune, q, n };
  const fromList = listQuery(state);
  const items = overview.items.flatMap((item) => {
    const project = rowsById.get(item.id);
    return project ? [{ project, windowEnd: item.window_end }] : [];
  });
  // Une ligne ne reçoit que ce qu'elle affiche : titre et résumé calculés ici, sans le texte de l'avis.
  const rows: ProjectRowItem[] = items.map(({ project: p, windowEnd }, index) => ({
    id: p.id,
    rank: index + 1,
    href: projectLinkFromList(p.id, fromList),
    heading: displayHeading(p),
    summary: p.title ? analysisSummary(p.project_analyses) : null,
    kind: p.kind,
    canton: p.canton,
    place: [p.commune?.trim(), p.canton].filter(Boolean).join(", "),
    published_on: p.published_on,
    inquiry_end: p.inquiry_end,
    offer_deadline: p.offer_deadline,
    window_end: windowEnd,
    companies: concerned.get(p.id) ?? [],
  }));
  const cells: CartoucheCell[] = VIEWS.map((v) => ({
    label: v.label,
    value: formatCount(overview.counts[v.code] ?? 0),
    // La case active rend la liste sans vue (« Pertinents ») ; les autres filtres restent.
    href: listHref(state, { vue: v.code === view ? undefined : v.code }),
    active: v.code === view,
  }));
  const kindLabel = KINDS.find((k) => k.code === kind)?.label;
  const cantonLabel = CANTONS.find((c) => c.code === canton)?.label;
  const viewLabel = VIEWS.find((v) => v.code === view)!.label;
  // Téléphone : les filtres actifs en une phrase à côté du bouton « Filtres ».
  const filterSentence = [viewLabel, company?.name ?? "toutes les entreprises", kindLabel?.toLowerCase() ?? "tous les types", cantonLabel ?? "tous les cantons"].join(
    ", ",
  );
  const activeFilters = [company, kind, canton].filter(Boolean).length;
  // Graphie de la commune telle qu'enregistrée (« Lancy » pour ?commune=lancy), sinon telle que saisie.
  const communeLabel = commune
    ? (items.map((i) => i.project.commune?.trim()).find((name) => name && communeKey(name) === communeKey(commune)) ?? commune)
    : null;
  const shown = rows.length;
  const more = Math.min(PAGE, overview.total - n);

  return (
    <div className="space-y-6 lg:space-y-8">
      <PageCartouche
        title="Projets"
        label="Projets en chiffres"
        cells={cells}
        below={
          company && company.communes.length > 0 ? (
            <p className="text-small text-muted">Communes prioritaires de {marks.get(company.id)?.short ?? company.name} d&apos;abord.</p>
          ) : undefined
        }
      />

      <div className="space-y-3">
        <Form action="/projets" role="search" className="flex min-w-0 gap-2">
          {/* La recherche garde la vue et les filtres posés, et repart des 30 premières lignes. */}
          {[...listQuery({ ...state, q: undefined, n: undefined })].map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value} />
          ))}
          <label htmlFor="projets-recherche" className="sr-only">
            Rechercher un projet, une commune, un n° de dossier
          </label>
          <input
            key={q ?? ""}
            id="projets-recherche"
            type="search"
            name="q"
            defaultValue={q ?? ""}
            maxLength={MAX_TEXT}
            // Texte d'invite court : il tient en entier à 375 px, à côté de la loupe ; le libellé complet reste lu.
            placeholder="Projet, commune, n° de dossier"
            autoComplete="off"
            className={cn(inputClass, "min-w-0 flex-1")}
          />
          <Button type="submit" icon={<Search aria-hidden />} className="max-sm:px-3">
            <span className="max-sm:sr-only">Rechercher</span>
          </Button>
        </Form>

        {communeLabel && (
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-small">
            <span className="inline-flex h-7 min-w-0 items-center rounded-full bg-surface-2 px-3 text-fg-2">
              <span className="truncate">
                Commune{" "}: <span className="font-medium text-fg">{communeLabel}</span>
              </span>
            </span>
            <Link
              href={listHref(state, { commune: undefined })}
              className="inline-flex h-(--control-h) items-center rounded-control px-1 font-medium text-accent hover:underline pointer-fine:h-8"
            >
              Retirer<span className="sr-only"> le filtre de commune</span>
            </Link>
          </p>
        )}

        {/* Téléphone et tablette : un bouton « Filtres » et une phrase ; la liste reste près du haut. */}
        <div className="flex min-w-0 items-center gap-3 lg:hidden">
          <ProjectFilters
            values={{ entreprise: company?.id ?? "", type: kind ?? "", canton: canton ?? "" }}
            kept={[...listQuery({ vue: state.vue, commune, q })]}
            activeCount={activeFilters}
            companies={companies.map((c) => ({ value: c.id, label: c.name }))}
            kinds={KINDS.map((k) => ({ value: k.code, label: k.label }))}
            cantons={CANTONS.map((c) => ({ value: c.code, label: c.label }))}
          />
          <p className="min-w-0 text-small text-muted">{filterSentence}.</p>
        </div>

        <div className="space-y-3 max-lg:hidden">
          <FilterTabs
            label="Filtrer par entreprise"
            tabs={[
              { href: listHref(state, { entreprise: undefined }), label: "Toutes les entreprises", active: !company },
              ...companies.map((c) => ({ href: listHref(state, { entreprise: c.id }), label: c.name, active: company?.id === c.id })),
            ]}
          />
          <div className="grid gap-3 xl:grid-cols-2 xl:gap-8">
            <FilterTabs
              label="Filtrer par type"
              tabs={[
                { href: listHref(state, { type: undefined }), label: "Tous les types", active: !kind },
                ...KINDS.map((k) => ({ href: listHref(state, { type: k.code }), label: k.label, active: kind === k.code })),
              ]}
            />
            <FilterTabs
              label="Filtrer par canton"
              tabs={[
                { href: listHref(state, { canton: undefined }), label: "Tous les cantons", active: !canton },
                ...CANTONS.map((c) => ({ href: listHref(state, { canton: c.code }), label: c.label, active: canton === c.code })),
              ]}
            />
          </div>
        </div>
      </div>

      <Panel flush>
        {shown > 0 ? (
          <>
            <ul className={listClass}>
              <ProjectRows rows={rows} today={today} />
            </ul>
            <MoreRowsFocus n={n} />
            {overview.total > n && (
              <div className="flex flex-col items-center gap-3 border-t border-line px-5 pt-4 pb-2 sm:flex-row sm:justify-between lg:px-6">
                <p className="text-small text-muted tabular-nums">
                  {formatCount(shown)} sur {formatCount(overview.total)}
                </p>
                {n < MAX_ROWS ? (
                  // Pas de défilement : la ligne suivante prend la place du bouton, et reçoit le focus (MoreRowsFocus).
                  <ButtonLink href={`${listHref(state, { n: n + PAGE })}#projet-${n + 1}`} scroll={false} className="max-sm:w-full">
                    Afficher {more} de plus
                  </ButtonLink>
                ) : (
                  <p className="text-small text-muted">Affinez la recherche pour voir les autres projets.</p>
                )}
              </div>
            )}
          </>
        ) : view === "nouveaux" && !q && !commune && !company && !kind && !canton ? (
          <EmptyState
            icon={<SearchX aria-hidden />}
            title="Rien de collecté aujourd'hui."
            action={
              <ButtonLink href={listHref(state, { vue: undefined })} size="sm">
                Voir les projets pertinents
              </ButtonLink>
            }
          />
        ) : (
          <EmptyState
            icon={<SearchX aria-hidden />}
            title="Aucun projet pour ces critères"
            action={
              q ? (
                <ButtonLink href={listHref(state, { q: undefined })} size="sm">
                  Effacer la recherche
                </ButtonLink>
              ) : company ? (
                <ButtonLink href={`/entreprises/${company.id}`} size="sm">
                  Vérifier {company.name}
                </ButtonLink>
              ) : kind || canton || commune ? (
                <ButtonLink href={listHref({ vue: view }, {})} size="sm">
                  Effacer les filtres
                </ButtonLink>
              ) : undefined
            }
          >
            {company ? (
              "Les projets apparaissent ici une fois analysés par l'IA. Vérifiez aussi les métiers et les cantons de l'entreprise."
            ) : (
              <>
                Modifiez les filtres, ou lancez une collecte depuis les{" "}
                <Link href="/parametres#collecte" className="font-medium text-accent hover:underline">
                  Paramètres
                </Link>
                .
              </>
            )}
          </EmptyState>
        )}
      </Panel>

      <footer className="space-y-1 text-small text-muted">
        <p>Sources : simap.ch — Ceci n&apos;est pas une publication officielle ; les données de simap.ch font foi.</p>
        <p>Vaud : données CAMAC, État de Vaud. Genève : Données SITG. Communes : geo.admin.ch (swisstopo).</p>
        <p>Résumés et pertinence proposés par l&apos;IA : à vérifier sur la source officielle.</p>
      </footer>
    </div>
  );
}
