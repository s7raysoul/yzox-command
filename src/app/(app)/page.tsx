import {
  BellRing,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Eye,
  FileClock,
  FilePlus2,
  FileWarning,
  Inbox,
  type LucideIcon,
  MessageSquareText,
  Receipt,
  SearchX,
  Send,
  Signpost,
  SquareKanban,
  SquareStack,
  Star,
} from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { buildAgendaEvents, EVENT_TYPES, type AgendaEvent, type AgendaEventType } from "@/agenda/events";
import { collectionHealth, STALE_MS } from "@/collectors/health";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Menu, menuItemClass } from "@/components/ui/menu";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass, panelLinkClass } from "@/components/ui/panel";
import { ScoreBadge } from "@/components/ui/score";
import { Tag } from "@/components/ui/tag";
import { expiringDocuments } from "@/documents/expiring";
import { addDays, statusLabel, type DocumentStatusKind } from "@/documents/status";
import { docTypeShort } from "@/documents/types";
import { getProfile, requireUser } from "@/lib/auth";
import { projectHeading, relativeDateTime, relativeDay, shortDate, todayZurich, zurichNowTime } from "@/lib/format";
import { CFC_LABELS, SOURCE_LABELS, SOURCES } from "@/lib/referentiels";
import { formatChf } from "@/offers/outcomes";
import { triageCounts, type TriageCounts } from "@/push/send";
import { displayName } from "@/team/rules";
import { CollectButton } from "./collect-button";

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

const DOCUMENTS_SHOWN = 8;
const OPPORTUNITIES_SHOWN = 8;
const EVENTS_SHOWN = 5;
const AGENDA_DAYS = 60;
// Heure suisse après laquelle la collecte du matin (5 h UTC) devrait être faite.
const MORNING_DEADLINE = "08:00";
// Lignes de correspondances lues pour la semaine (tri et dédoublonnage en mémoire).
const MATCH_ROWS = 1000;

const longDay = new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Zurich" });

const DOC_TONES: Record<DocumentStatusKind, BadgeTone> = { valide: "success", bientot: "warning", expire: "danger", sans_date: "neutral" };

const EVENT_ICONS: Record<AgendaEventType, LucideIcon> = {
  delai_offre: FileClock,
  date_cle: CalendarClock,
  fin_enquete: Signpost,
  action: MessageSquareText,
  document: FileWarning,
};

function plural(count: number, one: string, many: string) {
  return count > 1 ? many : one;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

async function loadDashboard(supabase: Supabase) {
  const today = todayZurich();
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const [
    companies,
    projectsTotal,
    projectsWeek,
    collection,
    sourceCounts,
    followUp,
    documents,
    drafts,
    followUps,
    events,
    matches,
    triage,
    readyMessages,
    draftsWithoutRecipient,
  ] = await Promise.all([
      supabase.from("companies").select("id, name, cfc_codes, is_active").order("name"),
      supabase.from("projects").select("id", { count: "exact", head: true }),
      supabase.from("projects").select("id", { count: "exact", head: true }).gte("published_on", weekAgo),
      collectionHealth(supabase),
      Promise.all(
        SOURCES.map(async (s) => {
          const { count } = await supabase.from("projects").select("id", { count: "exact", head: true }).eq("source", s.code);
          return [s.code, count ?? 0] as const;
        }),
      ),
      loadFollowUp(supabase, today),
      // Attestations expirées ou qui expirent dans les 30 jours (une erreur de lecture ne bloque pas l'accueil).
      expiringDocuments(supabase, 30).catch(() => []),
      supabase.from("offer_drafts").select("id", { count: "exact", head: true }).in("status", ["brouillon", "pret"]),
      supabase.from("follow_ups").select("id", { count: "exact", head: true }).eq("status", "a_valider"),
      buildAgendaEvents(supabase, { from: today, to: addDays(today, AGENDA_DAYS) }).catch(() => null),
      // Projets pertinents de la semaine, du plus récent au plus ancien (toutes entreprises).
      supabase
        .from("project_matches")
        .select("project_id, company_id, score, priority, published_on")
        .gte("score", 2)
        .gte("published_on", weekAgo)
        .order("published_on", { ascending: false })
        .order("project_id")
        .limit(MATCH_ROWS),
      // File du tri du jour (une erreur de lecture ne bloque pas l'accueil : la ligne du Tri disparaît).
      triageCounts(supabase, today).catch((): TriageCounts => ({ toTriage: 0, closingSoon: 0, reachable: 0 })),
      // Messages communs rédigés, à envoyer, poster ou appeler.
      supabase.from("project_contacts").select("id", { count: "exact", head: true }).in("status", ["pret", "a_imprimer"]),
      supabase.from("offer_drafts").select("id", { count: "exact", head: true }).in("status", ["brouillon", "pret"]).is("recipient_email", null),
    ]);

  const activeCompanies = (companies.data ?? []).filter((c) => c.is_active);
  // Projets pertinents des 7 derniers jours, par entreprise (comptés en base : pas de limite de lignes).
  const matchCounts = new Map(
    await Promise.all(
      activeCompanies.map(async (c) => {
        const { count } = await supabase
          .from("project_matches")
          .select("project_id", { count: "exact", head: true })
          .eq("company_id", c.id)
          .gte("score", 2)
          .gte("published_on", weekAgo);
        return [c.id, count ?? 0] as const;
      }),
    ),
  );

  return {
    today,
    // Toutes les entreprises (actives ou non) : chacune peut établir un devis sur plans.
    companies: companies.data ?? [],
    activeCompanies,
    projectsTotal: projectsTotal.count ?? 0,
    projectsWeek: projectsWeek.count ?? 0,
    // Dernier passage par source, et état d'ensemble de la collecte (dernière réussite, ancienne ou non).
    lastRuns: collection.lastRuns,
    collection,
    totals: new Map<string, number>(sourceCounts),
    followUp,
    documents,
    drafts: drafts.count ?? 0,
    draftsWithoutRecipient: draftsWithoutRecipient.count ?? 0,
    followUps: followUps.count ?? 0,
    triage,
    readyMessages: readyMessages.count ?? 0,
    events,
    matchRows: matches.data ?? [],
    matchCounts,
  };
}

const DUE_SHOWN = 5;
const HOT_SHOWN = 5;

/**
 * Suivi commercial : actions prévues aujourd'hui ou en retard, devis en attente de réponse.
 * Envois d'offres et devis sur plans envoyés au client, mêlés. Devis « chauds » : en attente, consultés en ligne par le
 * client ces 7 derniers jours.
 */
async function loadFollowUp(supabase: Supabase, today: string) {
  const hotSince = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [due, dueQuotes, quotes, planQuotes, hot] = await Promise.all([
    supabase
      .from("offer_drafts")
      .select("id, project_id, company_id, next_action_on, projects(title, description, nature, project_analyses(summary)), companies(name)", { count: "exact" })
      .eq("status", "envoye")
      .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
      .lte("next_action_on", today)
      .order("next_action_on", { ascending: true })
      .limit(DUE_SHOWN),
    supabase
      .from("quotes")
      .select("id, title, client_name, company_id, next_action_on, companies(name)", { count: "exact" })
      .not("sent_at", "is", null)
      .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
      .lte("next_action_on", today)
      .order("next_action_on", { ascending: true })
      .limit(DUE_SHOWN),
    // Un message commun compte une fois : les lignes membres recopient l'étape « devis » de la ligne signataire.
    supabase.from("offer_drafts").select("outcome_amount", { count: "exact" }).eq("status", "envoye").eq("group_member", false).eq("outcome", "devis").limit(1000),
    // Devis sur plans en attente de réponse : envoyés, à l'étape « devis », sans réponse notée.
    supabase
      .from("quotes")
      .select("outcome_amount", { count: "exact" })
      .not("sent_at", "is", null)
      .eq("outcome", "devis")
      .is("replied_at", null)
      .limit(1000),
    supabase
      .from("quotes")
      .select("id, title, client_name, company_id, view_count, last_viewed_at, companies(name)", { count: "exact" })
      .not("sent_at", "is", null)
      .eq("outcome", "devis")
      .is("replied_at", null)
      .is("accepted_at", null)
      .gte("last_viewed_at", hotSince)
      .order("last_viewed_at", { ascending: false })
      .limit(HOT_SHOWN),
  ]);
  const dueItems = [
    ...(due.data ?? []).map((d) => ({
      key: `offre-${d.id}`,
      href: `/projets/${d.project_id}/offre/${d.company_id}`,
      title: projectHeading(d.projects, "Projet"),
      company: d.companies?.name,
      client: null as string | null,
      next_action_on: d.next_action_on,
    })),
    ...(dueQuotes.data ?? []).map((q) => ({
      key: `devis-${q.id}`,
      href: `/entreprises/${q.company_id}/devis/${q.id}`,
      title: q.title,
      company: q.companies?.name,
      client: q.client_name,
      next_action_on: q.next_action_on,
    })),
  ]
    .sort((a, b) => (a.next_action_on ?? "").localeCompare(b.next_action_on ?? ""))
    .slice(0, DUE_SHOWN);
  const amounts = [...(quotes.data ?? []), ...(planQuotes.data ?? [])];
  return {
    due: dueItems,
    dueCount: (due.count ?? 0) + (dueQuotes.count ?? 0),
    quoteCount: (quotes.count ?? 0) + (planQuotes.count ?? 0),
    hot: (hot.data ?? []).map((q) => ({
      key: `devis-${q.id}`,
      href: `/entreprises/${q.company_id}/devis/${q.id}`,
      title: q.title,
      company: q.companies?.name,
      client: q.client_name,
      viewCount: q.view_count,
      lastViewedAt: q.last_viewed_at!,
    })),
    hotCount: hot.count ?? 0,
    quoteAmount: amounts.reduce((sum, q) => sum + Number(q.outcome_amount ?? 0), 0),
  };
}

type MatchRow = { project_id: string; company_id: string; score: number | null; priority: boolean | null; published_on: string | null };

type Relevant = { score: number; priority: boolean; companyIds: string[]; publishedOn: string };

/** Projets distincts avec le meilleur score et les entreprises concernées, du jour le plus récent au plus ancien puis du meilleur score au moins bon. */
function groupMatches(rows: MatchRow[], companyId: string | null) {
  const byProject = new Map<string, Relevant>();
  for (const row of rows) {
    if (companyId && row.company_id !== companyId) continue;
    const entry = byProject.get(row.project_id) ?? { score: 0, priority: false, companyIds: [], publishedOn: row.published_on ?? "" };
    entry.score = Math.max(entry.score, row.score ?? 0);
    entry.priority ||= row.priority === true;
    entry.companyIds.push(row.company_id);
    byProject.set(row.project_id, entry);
  }
  // Tri d'affichage seulement : les lignes chargées ne changent pas.
  const sorted = [...byProject].sort(
    ([, a], [, b]) => (a.publishedOn < b.publishedOn ? 1 : a.publishedOn > b.publishedOn ? -1 : 0) || b.score - a.score || Number(b.priority) - Number(a.priority),
  );
  return new Map(sorted);
}

async function loadOpportunities(supabase: Supabase, ids: string[]) {
  if (ids.length === 0) return [];
  const { data } = await supabase
    .from("projects")
    .select("id, title, description, nature, commune, canton, kind, offer_deadline, published_on, project_analyses(summary)")
    .in("id", ids);
  const byId = new Map((data ?? []).map((p) => [p.id, p]));
  return ids.map((id) => byId.get(id)).filter((p) => p != null);
}

export default async function HomePage({ searchParams }: { searchParams: Promise<{ entreprise?: string }> }) {
  const { entreprise } = await searchParams;
  const { supabase, user } = await requireUser();
  const [data, profile] = await Promise.all([loadDashboard(supabase), getProfile(supabase, user.id)]);
  const { today, activeCompanies, followUp, documents, events } = data;

  const company = activeCompanies.find((c) => c.id === entreprise) ?? null;
  const allRelevant = groupMatches(data.matchRows, null);
  const relevant = company ? groupMatches(data.matchRows, company.id) : allRelevant;
  const shownIds = [...relevant.keys()].slice(0, OPPORTUNITIES_SHOWN);
  const opportunities = await loadOpportunities(supabase, shownIds);
  const companyNames = new Map(activeCompanies.map((c) => [c.id, c.name]));

  // Nom complet du profil (« Fabrice Sousa »), sinon le début de l'e-mail.
  const greetingName = capitalize(displayName(profile?.full_name, user.email));
  const truncated = data.matchRows.length >= MATCH_ROWS;
  const relevantCount = allRelevant.size;
  const companyCount = company ? (data.matchCounts.get(company.id) ?? 0) : 0;
  const opportunitiesSummary = company
    ? `${companyCount.toLocaleString("fr-CH")} ${plural(companyCount, "projet pertinent", "projets pertinents")} pour ${company.name} ces 7 derniers jours.`
    : `${truncated ? "Plus de " : ""}${relevantCount.toLocaleString("fr-CH")} ${plural(relevantCount, "projet pertinent", "projets pertinents")} sur ${data.projectsWeek.toLocaleString("fr-CH")} publiés ces 7 derniers jours.`;

  const moreDue = followUp.dueCount - followUp.due.length;
  const shownDocuments = documents.slice(0, DOCUMENTS_SHOWN);
  const nextEvents = events?.slice(0, EVENTS_SHOWN) ?? [];
  const tasks = buildTasks(data);

  // Opportunités regroupées par jour de publication (déjà triées : jour, puis score).
  const days: { day: string; items: typeof opportunities }[] = [];
  for (const p of opportunities) {
    const day = relevant.get(p.id)?.publishedOn || p.published_on || "";
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push(p);
    else days.push({ day, items: [p] });
  }
  const yesterday = addDays(today, -1);

  return (
    <div className="space-y-8 lg:space-y-10">
      <header className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-page-sm text-fg lg:text-page">Bonjour {greetingName}</h1>
          <p className="mt-1.5 text-body text-muted">
            <span className="text-fg-2">{capitalize(longDay.format(new Date()))}.</span> {headline(data)}
          </p>
        </div>
        {data.companies.length > 0 && (
          // Devis sur plans : on choisit l'entreprise (ou plusieurs), puis on arrive sur le formulaire du devis.
          <Menu
            label="Nouveau devis : choisir l'entreprise"
            className="max-sm:w-full"
            // Secondaire : le bouton principal de la page est celui de la première tâche (le Tri, le matin).
            triggerClassName={buttonClass({ variant: "secondary", className: "w-full" })}
            trigger={
              <>
                <FilePlus2 aria-hidden />
                Nouveau devis
                <ChevronDown aria-hidden />
              </>
            }
            header={<p className="px-3 py-1.5 text-small text-muted">Pour quelle entreprise ?</p>}
          >
            {data.companies.map((c) => (
              <Link key={c.id} href={`/entreprises/${c.id}/devis`} role="menuitem" className={menuItemClass}>
                {c.name}
              </Link>
            ))}
            {/* Mêmes plans et mêmes travaux, un devis par entreprise cochée : seulement s'il y a de quoi en cocher plusieurs. */}
            {data.companies.length > 1 && (
              <>
                <div role="separator" className="my-1 border-t border-line" />
                <Link href="/devis/nouveau" role="menuitem" className={menuItemClass}>
                  Plusieurs entreprises…
                </Link>
              </>
            )}
          </Menu>
        )}
      </header>

      {/* Ordinateur : les tâches à gauche, les échéances à droite, puis les opportunités et les sources en pleine largeur.
          Téléphone : dans l'ordre du code. */}
      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <Panel title="À faire" flush className="lg:col-span-7">
          {tasks.length > 0 ? (
            <ul className={listClass}>
              {tasks.map((task, index) => (
                <TaskRow key={task.key} task={task} primary={index === 0}>
                  {task.key === "suivi" && (
                    <>
                      <ul className="space-y-0.5">
                        {followUp.due.map((d) => {
                          const late = d.next_action_on != null && d.next_action_on < today;
                          return (
                            <li key={d.key}>
                              <SubRow href={d.href}>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-medium text-fg">{d.title}</span>
                                  <Meta className="mt-0.5">
                                    <MetaItem kind="company">{d.company}</MetaItem>
                                    <MetaItem kind="person" title="Client">
                                      {d.client}
                                    </MetaItem>
                                  </Meta>
                                </span>
                                {late ? (
                                  <Badge tone="danger" title={`Prévue le ${shortDate(d.next_action_on, today)}`}>
                                    En retard
                                  </Badge>
                                ) : (
                                  <Badge tone="signal">Aujourd&apos;hui</Badge>
                                )}
                              </SubRow>
                            </li>
                          );
                        })}
                      </ul>
                      {moreDue > 0 && (
                        <p className="mt-1 text-small text-muted">
                          Et {moreDue} {plural(moreDue, "autre", "autres")} dans le suivi.
                        </p>
                      )}
                    </>
                  )}
                  {task.key === "devis" && followUp.hot.length > 0 && (
                    <>
                      <ul className="space-y-0.5">
                        {followUp.hot.map((q) => (
                          <li key={q.key}>
                            <SubRow href={q.href}>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium text-fg">{q.title}</span>
                                <Meta className="mt-0.5">
                                  <MetaItem kind="company">{q.company}</MetaItem>
                                  <MetaItem kind="person" title="Client">
                                    {q.client}
                                  </MetaItem>
                                  <MetaItem icon={<Eye aria-hidden />} title="Consultations du devis en ligne" wrap>
                                    {q.viewCount > 1 ? `${q.viewCount} fois, la dernière ` : ""}
                                    {relativeDateTime(q.lastViewedAt, today)}
                                  </MetaItem>
                                </Meta>
                              </span>
                              <Badge tone="signal">Consulté</Badge>
                            </SubRow>
                          </li>
                        ))}
                      </ul>
                      {followUp.hotCount > followUp.hot.length && (
                        <p className="mt-1 text-small text-muted">
                          Et {followUp.hotCount - followUp.hot.length}{" "}
                          {plural(followUp.hotCount - followUp.hot.length, "autre consulté", "autres consultés")} ces 7 derniers jours.
                        </p>
                      )}
                    </>
                  )}
                  {task.key === "documents" && (
                    <>
                      <ul className="space-y-0.5">
                        {shownDocuments.map((d) => (
                          <li key={d.id}>
                            <SubRow href={`/entreprises/${d.company_id}#documents`}>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium text-fg">{d.label ?? docTypeShort(d.doc_type)}</span>
                                <Meta className="mt-0.5">
                                  <MetaItem kind="company">{d.company_name}</MetaItem>
                                  <MetaItem kind="date">{shortDate(d.expires_on, today)}</MetaItem>
                                </Meta>
                              </span>
                              <Badge tone={DOC_TONES[d.status.kind]}>{statusLabel(d.status)}</Badge>
                            </SubRow>
                          </li>
                        ))}
                      </ul>
                      {documents.length > shownDocuments.length && (
                        <p className="mt-1 text-small text-muted">
                          Et {documents.length - shownDocuments.length} {plural(documents.length - shownDocuments.length, "autre", "autres")} dans les
                          fiches des entreprises.
                        </p>
                      )}
                    </>
                  )}
                </TaskRow>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<CircleCheck aria-hidden />} title="Tout est à jour">
              Aucun brouillon, relance ni action en attente. Les nouveaux projets arrivent chaque matin.
            </EmptyState>
          )}
        </Panel>

        <Panel
          title="Prochaines échéances"
          flush
          className="lg:col-span-5"
          action={
            <Link href="/agenda" className={panelLinkClass}>
              Voir l&apos;agenda
            </Link>
          }
        >
          {events === null ? (
            <p className="px-5 pb-3 text-small text-danger lg:px-6">Les échéances n&apos;ont pas pu être lues. Rechargez la page.</p>
          ) : nextEvents.length === 0 ? (
            <EmptyState icon={<CalendarClock aria-hidden />} title="Aucune échéance">
              Rien de prévu dans les {AGENDA_DAYS} prochains jours.
            </EmptyState>
          ) : (
            <ul className={listClass}>
              {nextEvents.map((event) => (
                <EventRow key={event.uid} event={event} today={today} />
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          id="opportunites"
          title="Nouvelles opportunités"
          description={
            <>
              {opportunitiesSummary}{" "}
              {!company && (
                <Link href="/entreprises" className="text-accent hover:underline">
                  {activeCompanies.length} {plural(activeCompanies.length, "entreprise active", "entreprises actives")}
                </Link>
              )}
            </>
          }
          flush
          className="lg:col-span-12"
          action={
            <Link href={company ? `/projets?entreprise=${company.id}` : "/projets"} className={panelLinkClass}>
              {company ? `Voir tous les projets de ${company.name}` : "Voir tous les projets"}
            </Link>
          }
        >
          {activeCompanies.length > 0 && (
            <FilterTabs
              label="Filtrer par entreprise"
              className="px-2 lg:px-3"
              tabs={[
                { href: "/", label: "Toutes les entreprises", count: relevantCount, active: !company },
                ...activeCompanies.map((c) => ({
                  href: `/?entreprise=${c.id}`,
                  label: c.name,
                  count: data.matchCounts.get(c.id) ?? 0,
                  active: company?.id === c.id,
                })),
              ]}
            />
          )}
          {company && (
            <p className="border-b border-line px-5 py-2.5 text-small text-muted lg:px-6">
              Métiers : {company.cfc_codes.map((code) => CFC_LABELS[code] ?? `CFC ${code}`).join(", ") || "aucun métier défini"}.
            </p>
          )}
          {opportunities.length > 0 ? (
            <ul className="sm:grid sm:grid-cols-[auto_minmax(0,1fr)_auto]">
              {days.map(({ day, items }) => (
                <Fragment key={day}>
                  <li className="border-b border-line bg-surface-2 px-5 py-2 sm:col-span-3 lg:px-6">
                    <h3 className="flex items-center gap-2 font-sans text-small font-medium text-fg-2">
                      {day ? relativeDay(day, today) : "Date inconnue"}
                      {day >= yesterday && <Badge tone="signal">Nouveau</Badge>}
                    </h3>
                  </li>
                  {items.map((p) => (
                    <OpportunityRow
                      key={p.id}
                      project={p}
                      match={relevant.get(p.id)!}
                      companyLabel={company ? null : companiesLabel(relevant.get(p.id)!.companyIds, companyNames)}
                      today={today}
                    />
                  ))}
                </Fragment>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<SearchX aria-hidden />}
              title="Aucun projet pertinent cette semaine"
              action={
                <ButtonLink href={company ? `/entreprises/${company.id}` : "/entreprises"} size="sm">
                  Vérifier les entreprises
                </ButtonLink>
              }
            >
              Lancez la collecte, ou vérifiez les métiers et les cantons {company ? "de l'entreprise" : "des entreprises"}.
            </EmptyState>
          )}
        </Panel>

        <SourcesPanel
          sources={SOURCES.map((s) => ({ source: s, run: data.lastRuns.get(s.code), total: data.totals.get(s.code) ?? 0 }))}
          projectsTotal={data.projectsTotal}
          today={today}
        />
      </div>
    </div>
  );
}

type Dashboard = Awaited<ReturnType<typeof loadDashboard>>;

/** Phrase d'accueil : ce qui attend l'utilisateur, avant les chiffres. Le matin, d'abord les chantiers à trier. */
function headline({ drafts, followUps, followUp, triage, readyMessages }: Dashboard) {
  if (triage.toTriage > 0) {
    const { toTriage: n, closingSoon: x } = triage;
    const closing = x === 0 ? "" : x === n ? `, qui ${plural(x, "ferme", "ferment tous")} cette semaine` : `, dont ${x} qui ${plural(x, "ferme", "ferment")} cette semaine`;
    const ready = readyMessages > 0 ? ` ${readyMessages} ${plural(readyMessages, "message prêt à partir", "messages prêts à partir")}.` : "";
    return `${n} ${plural(n, "chantier à trier", "chantiers à trier")}${closing}.${ready}`;
  }
  const parts = [
    drafts > 0 ? `${drafts} ${plural(drafts, "brouillon", "brouillons")}` : null,
    followUps > 0 ? `${followUps} ${plural(followUps, "relance", "relances")}` : null,
  ].filter(Boolean);
  if (parts.length > 0) return `${parts.join(" et ")} ${drafts + followUps > 1 ? "vous attendent" : "vous attend"}.`;
  if (followUp.dueCount > 0)
    return `${followUp.dueCount} ${plural(followUp.dueCount, "action de suivi prévue", "actions de suivi prévues")} pour aujourd'hui.`;
  return "Rien n'attend votre validation.";
}

type TaskTone = "signal" | "danger" | "warning" | "neutral";

type Task = { key: string; icon: LucideIcon; tone: TaskTone; title: string; detail?: string; href: string; action: string };

/** « 3 ferment cette semaine, 5 joignables tout de suite. » ; un seul chantier : « Il ferme cette semaine. » */
function triageDetail({ toTriage, closingSoon, reachable }: TriageCounts) {
  const parts =
    toTriage === 1
      ? [closingSoon > 0 && "il ferme cette semaine", reachable > 0 && "il est joignable tout de suite"]
      : [
          closingSoon > 0 && `${closingSoon} ${plural(closingSoon, "ferme", "ferment")} cette semaine`,
          reachable > 0 && `${reachable} ${plural(reachable, "joignable", "joignables")} tout de suite`,
        ];
  const said = parts.filter(Boolean).join(toTriage === 1 ? " et " : ", ");
  return said ? `${capitalize(said)}.` : "Un geste par chantier : on y va, écarter ou plus tard.";
}

/** Lignes « À faire », dans l'ordre d'importance ; la première porte le bouton principal de la page. */
function buildTasks({ drafts, draftsWithoutRecipient, followUps, followUp, documents, today, triage, readyMessages, collection }: Dashboard): Task[] {
  const tasks: Task[] = [];
  if (triage.toTriage > 0) {
    const stale = !collection.stale
      ? null
      : collection.lastSuccessAt
        ? // « 28 oct. » finit déjà la phrase.
          `Pas de collecte depuis le ${shortDate(collection.lastSuccessAt, today)}`.replace(/([^.])$/, "$1.")
        : "Aucune collecte réussie pour l'instant.";
    tasks.push({
      key: "tri",
      icon: SquareStack,
      tone: "signal",
      title: `${triage.toTriage} ${plural(triage.toTriage, "chantier à trier", "chantiers à trier")}`,
      detail: [triageDetail(triage), stale].filter(Boolean).join(" "),
      href: "/tri",
      action: "Trier les chantiers",
    });
  }
  if (readyMessages > 0)
    tasks.push({
      key: "prets",
      icon: Send,
      tone: "signal",
      title: `${readyMessages} ${plural(readyMessages, "message prêt à partir", "messages prêts à partir")}`,
      detail: "E-mail, courrier ou appel : un geste chacun.",
      href: "/tri#prets",
      action: "Voir les messages",
    });
  if (drafts > 0)
    tasks.push({
      key: "brouillons",
      icon: Inbox,
      tone: "signal",
      title: `${drafts} ${plural(drafts, "brouillon à relire et envoyer", "brouillons à relire et envoyer")}`,
      detail: `Rien ne part sans votre validation.${draftsWithoutRecipient > 0 ? ` Dont ${draftsWithoutRecipient} sans destinataire.` : ""}`,
      href: "/a-valider",
      action: "Relire les brouillons",
    });
  if (followUps > 0)
    tasks.push({
      key: "relances",
      icon: BellRing,
      tone: "signal",
      title: `${followUps} ${plural(followUps, "relance prête à envoyer", "relances prêtes à envoyer")}`,
      detail: "Envois restés sans réponse et permis délivrés.",
      href: "/a-valider#relances",
      action: "Voir les relances",
    });
  if (followUp.dueCount > 0) {
    // La liste est triée de la plus ancienne à la plus récente : la première dit s'il y a du retard.
    const late = followUp.due.some((d) => d.next_action_on != null && d.next_action_on < today);
    tasks.push({
      key: "suivi",
      icon: SquareKanban,
      tone: late ? "danger" : "signal",
      title: `${followUp.dueCount} ${plural(followUp.dueCount, "action de suivi", "actions de suivi")} pour aujourd'hui${late ? " ou en retard" : ""}`,
      href: "/suivi",
      action: "Ouvrir le suivi",
    });
  }
  if (followUp.quoteCount > 0)
    tasks.push({
      key: "devis",
      icon: Receipt,
      // Des devis consultés cette semaine : le client hésite, c'est le moment de l'appeler.
      tone: followUp.hotCount > 0 ? "signal" : "neutral",
      title: `${followUp.quoteCount} devis en attente de réponse`,
      detail: [
        followUp.quoteAmount > 0 ? `${formatChf(followUp.quoteAmount)} au total.` : "Montants non renseignés.",
        followUp.hotCount > 0
          ? `${followUp.hotCount} ${plural(followUp.hotCount, "consulté", "consultés")} par le client ces 7 derniers jours.`
          : null,
      ]
        .filter(Boolean)
        .join(" "),
      href: "/suivi?etape=devis",
      action: "Voir les devis",
    });
  if (documents.length > 0) {
    const companies = new Set(documents.map((d) => d.company_id));
    tasks.push({
      key: "documents",
      icon: FileWarning,
      tone: documents.some((d) => d.status.kind === "expire") ? "danger" : "warning",
      title: `${documents.length} ${plural(documents.length, "document à renouveler", "documents à renouveler")}`,
      detail: "Attestations expirées ou qui expirent dans les 30 jours.",
      href: companies.size === 1 ? `/entreprises/${documents[0].company_id}#documents` : "/entreprises",
      action: "Voir les documents",
    });
  }
  return tasks;
}

const TASK_TONES: Record<TaskTone, string> = {
  signal: "bg-signal-soft text-on-signal dark:text-signal",
  danger: "bg-danger-soft text-danger",
  warning: "bg-warning-soft text-warning",
  neutral: "bg-surface-2 text-fg-2",
};

/**
 * Ligne « À faire » : toute la ligne est un lien (icône, phrase, détail). Sur ordinateur, un bouton à droite dit l'action ;
 * au téléphone, un chevron. Éléments détaillés dessous (children), hors du lien.
 */
function TaskRow({ task, primary, children }: { task: Task; primary: boolean; children?: React.ReactNode }) {
  const Icon = task.icon;
  return (
    <li>
      <Link href={task.href} className="group flex min-h-14 items-center gap-4 px-5 py-3.5 transition-colors hover:bg-surface-2 lg:px-6">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", TASK_TONES[task.tone])}>
          <Icon aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-fg">{task.title}</span>
          {task.detail && <span className="block text-small text-muted">{task.detail}</span>}
        </span>
        <span
          aria-hidden
          className={buttonClass({
            variant: primary ? "primary" : "secondary",
            size: "sm",
            className: cn("max-sm:hidden", primary ? "group-hover:bg-accent-hover" : "group-hover:border-faint"),
          })}
        >
          {task.action}
        </span>
        <ChevronRight className="text-faint sm:hidden" aria-hidden />
      </Link>
      {children && <div className="-mt-1 pr-3 pb-3 pl-[60px] lg:pl-[64px]">{children}</div>}
    </li>
  );
}

function SubRow({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="-ml-3 flex min-w-0 items-center gap-3 rounded-row px-3 py-2 text-[15px] transition-colors hover:bg-surface-2">
      {children}
    </Link>
  );
}

/** Entreprises d'une opportunité : un nom, ou « 3 entreprises » (liste complète en info-bulle). */
function companiesLabel(ids: string[], names: Map<string, string>) {
  const list = [...new Set(ids)].map((id) => names.get(id)).filter((name): name is string => Boolean(name));
  if (list.length === 0) return null;
  return { text: list.length === 1 ? list[0] : `${list.length} entreprises`, title: list.join(", ") };
}

type Opportunity = Awaited<ReturnType<typeof loadOpportunities>>[number];

/** Ligne d'opportunité : score et type, titre, une ligne d'informations (commune, entreprise), délai d'offre à droite (sous-grille). */
function OpportunityRow({
  project: p,
  match,
  companyLabel,
  today,
}: {
  project: Opportunity;
  match: Relevant;
  companyLabel: { text: string; title: string } | null;
  today: string;
}) {
  const heading = projectHeading(p);
  const deadline = p.kind === "appel_offres" && p.offer_deadline ? p.offer_deadline : null;
  return (
    <li className="border-b border-line last:border-b-0 sm:col-span-3 sm:grid sm:grid-cols-subgrid">
      <Link
        href={`/projets/${p.id}`}
        className="flex min-w-0 flex-col gap-1.5 px-5 py-3.5 transition-colors hover:bg-surface-2 sm:col-span-3 sm:grid sm:grid-cols-subgrid sm:items-center sm:gap-x-6 lg:px-6"
      >
        {/* État à gauche (pertinence, type) ; à droite, le délai d'offre. */}
        <span className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-start sm:gap-1.5">
          <ScoreBadge score={match.score} />
          <Tag kind={p.kind} />
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 font-medium text-fg">{heading}</span>
          <Meta className="mt-1">
            <MetaItem kind="place">{[p.commune, p.canton].filter(Boolean).join(", ")}</MetaItem>
            {companyLabel && (
              <MetaItem kind="company" title={companyLabel.title}>
                {companyLabel.text}
              </MetaItem>
            )}
            {match.priority && (
              <MetaItem icon={<Star className="text-accent" aria-hidden />} className="text-accent">
                Commune prioritaire
              </MetaItem>
            )}
          </Meta>
        </span>
        <span className={cn("flex sm:justify-end", !deadline && "max-sm:hidden")}>
          {deadline && <Deadline date={deadline} label="Délai d'offre" today={today} showDate />}
        </span>
      </Link>
    </li>
  );
}

type HealthState = "ok" | "old" | "error" | "running" | "idle" | "off";

const HEALTH: Record<HealthState, { dot: string; text: string }> = {
  ok: { dot: "bg-success", text: "text-fg-2" },
  old: { dot: "bg-warning", text: "text-warning" },
  error: { dot: "bg-danger", text: "text-danger" },
  running: { dot: "bg-accent", text: "text-accent" },
  idle: { dot: "bg-faint", text: "text-muted" },
  off: { dot: "bg-faint", text: "text-muted" },
};

/**
 * État d'une source, en mots. La collecte tourne vers 6–7 h : après 8 h, une dernière collecte d'un jour précédent
 * est signalée en orange (« Pas de collecte ce matin »).
 */
function sourceHealth(
  source: (typeof SOURCES)[number],
  run: { status: string; finished_at: string | null; started_at: string } | undefined,
  today: string,
): { state: HealthState; label: string; when?: string; at?: string } {
  if (!source.authorized || !source.ready) return { state: "off", label: "Source désactivée" };
  if (!run) return { state: "idle", label: "Jamais collectée" };
  if (run.status === "running" || run.status === "queued") return { state: "running", label: "Collecte en cours…" };
  const at = run.finished_at ?? run.started_at;
  const when = relativeDateTime(at, today);
  if (run.status === "error") return { state: "error", label: "Échec de la collecte", when, at };
  const age = Date.now() - Date.parse(at);
  const missedThisMorning = todayZurich(new Date(at)) < today && zurichNowTime() >= MORNING_DEADLINE;
  if (age > STALE_MS || missedThisMorning) return { state: "old", label: "Pas de collecte ce matin", when: `dernière ${when}`, at };
  return { state: "ok", label: `Collecté ${when}`, at };
}

type SourceRun = { status: string; finished_at: string | null; started_at: string; new_count: number | null; error: string | null };
type SourceLine = { source: (typeof SOURCES)[number]; run: SourceRun | undefined; total: number };

/** Résumé d'un groupe de sources dans le même état (« Pas de collecte ce matin pour les 5 sources, dernière … »). */
function groupSummary(state: HealthState, count: number, of: number, latest: string | undefined, today: string) {
  const scope = count === of ? `les ${count} sources` : `${count} sources sur ${of}`;
  const when = latest ? relativeDateTime(latest, today) : null;
  switch (state) {
    case "ok":
      return `Collecte faite pour ${scope}${when ? `, la dernière ${when}` : ""}.`;
    case "old":
      return `Pas de collecte ce matin pour ${scope}${when ? `, dernière ${when}` : ""}.`;
    case "error":
      return `Échec de la collecte pour ${scope}${when ? `, ${when}` : ""}.`;
    case "running":
      return `Collecte en cours pour ${scope}…`;
    case "idle":
      return `Jamais collectées : ${scope}.`;
    case "off":
      return `Désactivées : ${scope}.`;
  }
}

/**
 * Sources : quand plusieurs sources sont dans le même état, une seule ligne le dit ; seules les sources différentes
 * ont leur propre ligne. Le détail de chaque source reste dans « Voir le détail par source ».
 */
function SourcesPanel({ sources, projectsTotal, today }: { sources: SourceLine[]; projectsTotal: number; today: string }) {
  const lines = sources.map((line) => ({ ...line, health: sourceHealth(line.source, line.run, today) }));
  const groups = new Map<HealthState, typeof lines>();
  for (const line of lines) groups.set(line.health.state, [...(groups.get(line.health.state) ?? []), line]);
  const [mainState, main] = [...groups].sort(([, a], [, b]) => b.length - a.length)[0] ?? [];
  const grouped = main && main.length > 1 ? main : [];
  const others = lines.filter((line) => !grouped.includes(line));
  const latest = grouped
    .map((line) => line.health.at)
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1);

  return (
    <Panel
      id="sources"
      title="Sources"
      description={`${projectsTotal.toLocaleString("fr-CH")} projets au total, collectés chaque matin.`}
      flush
      className="lg:col-span-12"
      action={<CollectButton size="sm" />}
    >
      <ul className={listClass}>
        {mainState && grouped.length > 0 && (
          <li className="flex min-w-0 items-center gap-2 px-5 py-3 lg:px-6">
            <span className={cn("size-2 shrink-0 rounded-full", HEALTH[mainState].dot)} aria-hidden />
            <span className={cn("font-medium", mainState === "ok" ? "text-fg" : HEALTH[mainState].text)}>
              {groupSummary(mainState, grouped.length, lines.length, latest, today)}
            </span>
          </li>
        )}
        {others.map((line) => (
          <SourceRow key={line.source.code} line={line} />
        ))}
      </ul>
      {grouped.length > 0 && (
        <details className="group border-t border-line px-5 lg:px-6">
          <summary className="flex h-11 cursor-pointer list-none items-center gap-1.5 text-small font-medium text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
            Voir le détail par source
          </summary>
          <ul className={cn(listClass, "-mx-5 border-t border-line lg:-mx-6")}>
            {lines.map((line) => (
              <SourceRow key={line.source.code} line={line} />
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}

function SourceRow({ line }: { line: SourceLine & { health: ReturnType<typeof sourceHealth> } }) {
  const { source: s, run, health } = line;
  const total = line.total.toLocaleString("fr-CH");
  const fresh = run?.new_count ?? 0;
  const counts =
    run && health.state !== "off" && health.state !== "running"
      ? `${fresh > 0 ? `${fresh} ${plural(fresh, "nouveau", "nouveaux")}` : "Aucun nouveau"}, ${total} au total`
      : `${total} au total`;
  return (
    <li className="min-w-0 px-5 py-3 lg:px-6">
      {/* Téléphone : chiffres sur leur propre ligne, pour ne pas couper le nom de la source. */}
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2">
          <span className={cn("size-2 shrink-0 self-center rounded-full", HEALTH[health.state].dot)} aria-hidden />
          <span className="truncate font-medium text-fg">{SOURCE_LABELS[s.code]}</span>
        </p>
        <p className="shrink-0 text-small text-muted tabular-nums max-sm:hidden">{counts}</p>
      </div>
      <p className="pl-4 text-small text-muted">
        <span className={HEALTH[health.state].text}>{health.label}</span>
        {health.when && `, ${health.when}`}
      </p>
      <p className="pl-4 text-small text-muted tabular-nums sm:hidden">{counts}</p>
      {health.state === "error" && run?.error && (
        <p title={run.error} className="line-clamp-2 pl-4 text-small text-danger">
          {run.error}
        </p>
      )}
    </li>
  );
}

/** Titre sans le préfixe « Remise des offres — » ou « Fin d'enquête — », déjà dit par l'icône et la date. */
function eventTitle(event: AgendaEvent) {
  if (event.type !== "delai_offre" && event.type !== "fin_enquete") return event.title;
  const index = event.title.indexOf(" — ");
  return index >= 0 ? event.title.slice(index + 3) : event.title;
}

/**
 * Informations utiles d'une échéance. Délais d'offre et fins d'enquête : entreprises et commune, lues dans le détail
 * (« Entreprises · Commune, VD ») ; autres types : leur nom (« Date clé », « Suivi »…).
 */
function eventMeta(event: AgendaEvent): { place?: string; companies?: { text: string; title: string }; label?: string } {
  if (event.type !== "delai_offre" && event.type !== "fin_enquete") {
    return { label: event.type === "document" ? (event.detail ?? EVENT_TYPES.document.label) : EVENT_TYPES[event.type].label };
  }
  const parts = (event.detail ?? "").split(" · ").filter(Boolean);
  // La commune finit par le canton (« Lausanne, VD ») ou n'est que le canton.
  const placeIndex = parts.findIndex((part) => /(^|, )[A-Z]{2}$/.test(part));
  const place = placeIndex >= 0 ? parts[placeIndex] : undefined;
  const names = parts.filter((_, index) => index !== placeIndex).flatMap((part) => part.split(", "));
  return {
    place,
    companies: names.length > 0 ? { text: names.length === 1 ? names[0] : `${names.length} entreprises`, title: names.join(", ") } : undefined,
    label: names.length === 0 && !place ? EVENT_TYPES[event.type].label : undefined,
  };
}

function EventRow({ event, today }: { event: AgendaEvent; today: string }) {
  const Icon = EVENT_ICONS[event.type] ?? CalendarClock;
  const meta = eventMeta(event);
  return (
    <li>
      <Link href={event.href} className="flex min-w-0 items-start gap-3 px-5 py-3.5 transition-colors hover:bg-surface-2 lg:px-6">
        <Icon className="mt-0.5 text-muted" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] font-medium text-fg">
            <span className="sr-only">{EVENT_TYPES[event.type].label} : </span>
            {eventTitle(event)}
          </span>
          <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small text-muted">
            <Deadline date={event.start ?? event.date} today={today} />
            <MetaItem kind="place">{meta.place}</MetaItem>
            {meta.companies && (
              <MetaItem kind="company" title={meta.companies.title}>
                {meta.companies.text}
              </MetaItem>
            )}
            {meta.label && <span className="min-w-0 truncate">{meta.label}</span>}
            {event.mandatory && <Badge tone="danger">Obligatoire</Badge>}
          </span>
        </span>
      </Link>
    </li>
  );
}
