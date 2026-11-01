import { Eye, EyeOff, ExternalLink, Newspaper, SearchX, Star } from "lucide-react";
import Link from "next/link";
import type { Analysis } from "@/analysis/prompt";
import { Badge, badgeClass } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass, panelLinkClass } from "@/components/ui/panel";
import { ScoreBadge } from "@/components/ui/score";
import { Tag } from "@/components/ui/tag";
import { requireUser } from "@/lib/auth";
import { projectHeading, shortDate, todayZurich } from "@/lib/format";
import { officialReference } from "@/lib/references";
import { CANTONS, CFC_LABELS, SOURCE_LABELS } from "@/lib/referentiels";
import { PageHeader } from "../page-header";

const KINDS = [
  { code: "enquete", label: "Mises à l'enquête" },
  { code: "appel_offres", label: "Appels d'offres" },
] as const;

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

/** Phrase d'en-tête : nombre de projets, et pour une entreprise, le niveau de pertinence affiché. */
function summary(count: number | null, company: { name: string } | undefined, withPossible: boolean, hasPriority: boolean) {
  if (count == null || count === 0) return undefined;
  const adjective = (many: boolean) =>
    withPossible ? (many ? "pertinents ou possibles" : "pertinent ou possible") : many ? "pertinents" : "pertinent";
  const scope = (many: boolean) => (company ? ` ${adjective(many)} pour ${company.name}` : "");
  if (count > 100) {
    return `Les 100 ${hasPriority ? "premiers" : "plus récents"} sur ${count.toLocaleString("fr-CH")} projets${scope(true)}${
      hasPriority ? ", communes prioritaires d'abord" : ""
    }.`;
  }
  const order = company ? (hasPriority ? ", communes prioritaires d'abord" : "") : count > 1 ? ", du plus récent au plus ancien" : "";
  return `${count} projet${count > 1 ? "s" : ""}${scope(count > 1)}${order}.`;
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
  const today = todayZurich();
  const filtered = Boolean(company || filters.type || filters.canton);

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader title="Projets" description={summary(count, company, Boolean(filters.tous), hasPriority)} />

      <div className="space-y-6">
        <div className="space-y-3">
          <FilterTabs
            label="Filtrer par entreprise"
            tabs={[
              { href: filterHref(filters, { entreprise: undefined, tous: undefined }), label: "Toutes les entreprises", active: !company },
              ...(companies ?? []).map((c) => ({ href: filterHref(filters, { entreprise: c.id }), label: c.name, active: company?.id === c.id })),
            ]}
          />
          <div className="grid gap-3 xl:grid-cols-2 xl:gap-8">
            <FilterTabs
              label="Filtrer par type"
              tabs={[
                { href: filterHref(filters, { type: undefined }), label: "Tous les types", active: !filters.type },
                ...KINDS.map((k) => ({ href: filterHref(filters, { type: k.code }), label: k.label, active: filters.type === k.code })),
              ]}
            />
            <FilterTabs
              label="Filtrer par canton"
              tabs={[
                { href: filterHref(filters, { canton: undefined }), label: "Tous les cantons", active: !filters.canton },
                ...CANTONS.map((c) => ({ href: filterHref(filters, { canton: c.code }), label: c.label, active: filters.canton === c.code })),
              ]}
            />
          </div>
          {company && (
            <Link
              href={filterHref(filters, { tous: filters.tous ? undefined : "1" })}
              scroll={false}
              className="inline-flex h-10 items-center gap-1.5 rounded-control text-small font-medium text-accent hover:underline pointer-fine:lg:h-8"
            >
              {filters.tous ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              {filters.tous ? "Masquer les projets seulement « possibles »" : "Afficher aussi les projets « possibles »"}
            </Link>
          )}
        </div>

        <Panel flush>
          {projects && projects.length > 0 ? (
            <ul className={listClass}>
              {projects.map((p) => {
                const analysis = (Array.isArray(p.project_analyses) ? p.project_analyses[0] : p.project_analyses) ?? null;
                const trades = ((analysis?.trades ?? []) as Analysis["trades"]).filter((t) => t.confidence !== "faible");
                const heading = projectHeading(p);
                const detail = p.title ? analysis?.summary : analysis?.summary ? p.description : null;
                const isTender = p.kind === "appel_offres";
                const contact = isTender ? p.contracting_authority : p.architect;
                const contactLabel = isTender ? "Adjudicateur" : "Architecte";
                const reference = officialReference(p);
                const match = matches.get(p.id);

                return (
                  // Toute la ligne ouvre le projet (lien du titre étendu) ; la source officielle reste un lien à part.
                  // Panneau sans en-tête : au survol, la première ligne suit l'arrondi du cadre.
                  <li key={p.id} className="relative px-5 py-4 transition-colors first:rounded-t-[15px] hover:bg-surface-2 lg:px-6">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          {match && <ScoreBadge score={match.score} />}
                          <Tag kind={p.kind} />
                          {match?.priority && (
                            <span className={badgeClass("accent")}>
                              <Star className="size-3.5" aria-hidden />
                              Commune prioritaire
                            </span>
                          )}
                          {analysis?.is_relevant_work === false && <Badge>Hors corps de métier</Badge>}
                          {match?.reason && <span className="min-w-0 text-small text-muted">{match.reason}</span>}
                        </div>
                        <h2 className="text-body font-medium font-stretch-normal tracking-normal text-fg">
                          <Link href={`/projets/${p.id}`} className="line-clamp-2 after:absolute after:inset-0 hover:text-accent">
                            {heading}
                          </Link>
                        </h2>
                        {detail && <p className="line-clamp-2 text-small text-muted">{detail}</p>}
                        <Meta className="pt-0.5">
                          <MetaItem kind="place">{[p.commune, p.canton].filter(Boolean).join(", ")}</MetaItem>
                          {contact && (
                            <MetaItem kind="person" title={`${contactLabel} : ${contact}`}>
                              {contactLabel} <span className="text-fg-2">{contact}</span>
                            </MetaItem>
                          )}
                          <MetaItem kind="reference">{reference && `${reference.label} ${reference.value}`}</MetaItem>
                          <MetaItem icon={<Newspaper aria-hidden />} title="Source de la publication">
                            {SOURCE_LABELS[p.source]}
                          </MetaItem>
                        </Meta>
                        {trades.length > 0 && (
                          // Au-dessus du lien étendu : l'info-bulle de chaque métier reste lisible.
                          <ul className="relative flex w-fit max-w-full flex-wrap gap-1.5 pt-1" aria-label="Métiers proposés par l'IA">
                            {trades.map((t) => (
                              <li key={t.cfc} title={t.reason}>
                                <Tag>{CFC_LABELS[t.cfc] ?? `CFC ${t.cfc}`}</Tag>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-small sm:flex-col sm:items-end sm:gap-y-1.5">
                        {p.published_on && <span className="text-muted tabular-nums">Publié le {shortDate(p.published_on, today)}</span>}
                        <ProjectDeadline offerDeadline={p.offer_deadline} inquiryEnd={p.inquiry_end} today={today} />
                        {p.official_url && (
                          <a
                            href={p.official_url}
                            target="_blank"
                            rel="noreferrer"
                            className={cn(panelLinkClass, "relative -mx-2")}
                          >
                            Source officielle
                            <ExternalLink className="size-3.5" aria-hidden />
                            <span className="sr-only">(nouvel onglet)</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={<SearchX aria-hidden />}
              title="Aucun projet pour ces critères"
              action={
                company ? (
                  <ButtonLink href={`/entreprises/${company.id}`} size="sm">
                    Vérifier {company.name}
                  </ButtonLink>
                ) : filtered ? (
                  <ButtonLink href="/projets" size="sm">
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
      </div>

      <footer className="space-y-1 text-small text-muted">
        <p>Sources : simap.ch — Ceci n&apos;est pas une publication officielle ; les données de simap.ch font foi.</p>
        <p>Vaud : données CAMAC, État de Vaud. Genève : Données SITG. Communes : geo.admin.ch (swisstopo).</p>
        <p>Résumés et métiers proposés par l&apos;IA : à vérifier sur la source officielle.</p>
      </footer>
    </div>
  );
}

/** Échéance d'un projet : délai d'offre (appel d'offres), sinon fin d'enquête ; une enquête close n'est pas une alerte. */
function ProjectDeadline({ offerDeadline, inquiryEnd, today }: { offerDeadline: string | null; inquiryEnd: string | null; today: string }) {
  if (offerDeadline) return <Deadline date={offerDeadline} label="Délai d'offre" today={today} showDate />;
  if (!inquiryEnd) return null;
  if (inquiryEnd < today) return <span className="text-muted tabular-nums">Enquête close le {shortDate(inquiryEnd, today)}</span>;
  return <Deadline date={inquiryEnd} label="Fin d'enquête" today={today} showDate />;
}
