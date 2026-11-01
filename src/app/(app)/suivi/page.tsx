import type { SupabaseClient } from "@supabase/supabase-js";
import { CircleCheck, Eye, EyeOff, Send } from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { projectHeading, relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { CLOSED_OUTCOMES, OUTCOMES, formatChf, type OutcomeState } from "@/offers/outcomes";
import { PageHeader } from "../page-header";
import { updateOutcome, updateQuoteOutcome } from "./actions";
import { OutcomeForm } from "./outcome-form";
import { STAGE_DOTS } from "./stages";

const LIMIT = 500;

// Envoi d'offre ou de prise de contact ; un message commun (contact_id) porte ses entreprises et son canal.
const OFFER_COLUMNS =
  "id, kind, recipient_email, sent_at, outcome, outcome_amount, outcome_note, next_action_on, project_id, company_id, projects(title, description, nature, commune, canton, project_analyses(summary)), companies(name), project_contacts(lead_company_id, company_ids, sent_via)";

/**
 * Messages communs envoyés au nom de cette entreprise par une autre, qui les a signés : leur carte (celle de la signataire)
 * figure aussi sous le filtre de cette entreprise.
 */
async function joinedMessages(supabase: SupabaseClient<Database>, companyId: string) {
  const { data: contacts } = await supabase
    .from("project_contacts")
    .select("id")
    .eq("status", "envoye")
    .contains("company_ids", [companyId])
    .neq("lead_company_id", companyId)
    .order("sent_at", { ascending: false })
    .limit(LIMIT);
  const ids = (contacts ?? []).map((c) => c.id);
  const chunks = await Promise.all(
    Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) =>
      supabase
        .from("offer_drafts")
        .select(OFFER_COLUMNS)
        .eq("status", "envoye")
        .eq("group_member", false)
        .in("contact_id", ids.slice(i * 200, i * 200 + 200)),
    ),
  );
  return chunks.flatMap((c) => c.data ?? []);
}

/** Entreprises d'un message commun, la signataire d'abord : « FS Chauffage, FS Plâtrerie ». */
function groupNames(contact: { lead_company_id: string; company_ids: string[] }, names: Map<string, string>) {
  const others = contact.company_ids
    .filter((id) => id !== contact.lead_company_id)
    .flatMap((id) => names.get(id) ?? [])
    .sort((a, b) => a.localeCompare(b, "fr"));
  const lead = names.get(contact.lead_company_id);
  return [...(lead ? [lead] : []), ...others].join(", ");
}

/** Date d'envoi selon le canal : un message commun peut être parti par courrier ou par téléphone. */
function sentLabel(kind: string, sentVia: string | null | undefined, sentAt: string | null, today: string) {
  if (!sentAt) return kind;
  const day = shortDate(sentAt, today);
  if (sentVia === "courrier") return `Lettre postée le ${day}`;
  if (sentVia === "telephone") return `Appel le ${day}`;
  return `${kind} envoyée le ${day}`;
}

// Avant 3 jours, un devis pas encore ouvert n'est pas un signal : le client n'a peut-être pas encore lu ses e-mails.
const UNOPENED_AFTER_MS = 3 * 86_400_000;

type QuoteViews = {
  sent_at: string | null;
  sent_message_id: string | null;
  accepted_at: string | null;
  outcome: string | null;
  view_count: number;
  last_viewed_at: string | null;
  views_tracked_since: string | null;
};

/**
 * Consultations du lien d'un devis encore en attente ; rien pour un devis sans lien, accepté ou clos. « Jamais ouvert »
 * seulement pour un envoi suivi : avant la mise en service du suivi, une consultation n'était pas comptée.
 */
function quoteViews(q: QuoteViews, today: string): Card["views"] {
  if (!q.sent_at || q.sent_message_id === null || q.accepted_at || (q.outcome && CLOSED_OUTCOMES.includes(q.outcome))) return null;
  if (q.view_count > 0) {
    const times = q.view_count > 1 ? `${q.view_count} fois` : "1 fois";
    return { text: q.last_viewed_at ? `Consulté ${times}, la dernière ${relativeDateTime(q.last_viewed_at, today)}` : `Consulté ${times}`, seen: true };
  }
  return q.views_tracked_since && Date.now() - Date.parse(q.sent_at) > UNOPENED_AFTER_MS ? { text: "Jamais ouvert", seen: false } : null;
}

type Filters = { entreprise?: string; etape?: string };

/** Carte du suivi : un envoi d'offre (ou de prise de contact) ou un devis sur plans envoyé au client. */
type Card = {
  key: string;
  title: string;
  href: string;
  company?: string;
  /** Message commun : « Message commun : FS Chauffage, FS Plâtrerie », affiché en entier (passe à la ligne). */
  group?: boolean;
  place?: string;
  client?: string | null;
  sentAt: string | null;
  sentLabel: string;
  recipient: string | null;
  /** Devis accepté en ligne par le client : « Accepté en ligne par … le … ». */
  accepted?: string | null;
  /** Devis envoyé avec son lien, en attente : « Consulté N fois, la dernière … », ou « Jamais ouvert » 3 jours après l'envoi. */
  views?: { text: string; seen: boolean } | null;
  outcome: string;
  amount: number | null;
  note: string | null;
  nextActionOn: string | null;
  action: (prev: OutcomeState, formData: FormData) => Promise<OutcomeState>;
};

function filterHref(entreprise?: string, etape?: string) {
  const params = new URLSearchParams();
  if (entreprise) params.set("entreprise", entreprise);
  if (etape) params.set("etape", etape);
  const query = params.toString();
  return query ? `/suivi?${query}` : "/suivi";
}

export default async function FollowUpPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const filters = await searchParams;
  const { supabase } = await requireUser();
  const today = todayZurich();

  // Toutes les entreprises pour nommer celles d'un message commun ; seules les actives servent de filtre.
  const { data: allCompanies } = await supabase.from("companies").select("id, name, is_active").order("name");
  const companies = (allCompanies ?? []).filter((c) => c.is_active);
  const companyNames = new Map((allCompanies ?? []).map((c) => [c.id, c.name]));
  const company = companies.find((c) => c.id === filters.entreprise);

  let offersQuery = supabase
    .from("offer_drafts")
    .select(OFFER_COLUMNS)
    .eq("status", "envoye")
    // Message commun : une seule carte, celle de l'entreprise signataire (les autres lignes suivent son résultat).
    .eq("group_member", false)
    .order("sent_at", { ascending: false, nullsFirst: false })
    .limit(LIMIT);
  // Devis sur plans envoyés au client : même suivi que les offres (une entreprise inactive reste sous « Toutes les entreprises »).
  let quotesQuery = supabase
    .from("quotes")
    .select(
      "id, number, title, client_name, sent_at, sent_to, sent_message_id, view_count, last_viewed_at, views_tracked_since, accepted_at, accepted_name, outcome, outcome_amount, outcome_note, next_action_on, company_id, companies(name)",
    )
    .not("sent_at", "is", null)
    .order("sent_at", { ascending: false })
    .limit(LIMIT);
  if (company) {
    offersQuery = offersQuery.eq("company_id", company.id);
    quotesQuery = quotesQuery.eq("company_id", company.id);
  }
  const [{ data: sent }, { data: quotes }, joined] = await Promise.all([
    offersQuery,
    quotesQuery,
    company ? joinedMessages(supabase, company.id) : [],
  ]);
  const offers = [...new Map([...(sent ?? []), ...joined].map((d) => [d.id, d])).values()];

  const cards: Card[] = [
    ...offers.map((d) => {
      const kind = d.kind === "offre" ? "Offre" : "Prise de contact";
      const group = d.project_contacts && d.project_contacts.company_ids.length > 1 ? d.project_contacts : null;
      return {
        key: `offre-${d.id}`,
        title: projectHeading(d.projects, "Projet"),
        href: `/projets/${d.project_id}/offre/${d.company_id}`,
        company: group ? `Message commun : ${groupNames(group, companyNames)}` : d.companies?.name,
        group: !!group,
        place: [d.projects?.commune, d.projects?.canton].filter(Boolean).join(", "),
        sentAt: d.sent_at,
        sentLabel: sentLabel(kind, d.project_contacts?.sent_via, d.sent_at, today),
        recipient: d.recipient_email,
        outcome: d.outcome ?? "en_attente",
        amount: d.outcome_amount,
        note: d.outcome_note,
        nextActionOn: d.next_action_on,
        action: updateOutcome.bind(null, d.id),
      };
    }),
    ...(quotes ?? []).map((q) => ({
      key: `devis-${q.id}`,
      title: q.title,
      href: `/entreprises/${q.company_id}/devis/${q.id}`,
      company: q.companies?.name,
      client: q.client_name,
      sentAt: q.sent_at,
      sentLabel: q.sent_at ? `Devis n° ${q.number} envoyé le ${shortDate(q.sent_at, today)}` : `Devis n° ${q.number}`,
      recipient: q.sent_to,
      accepted: q.accepted_at ? `Accepté en ligne par ${q.accepted_name} le ${shortDate(q.accepted_at, today)}` : null,
      views: quoteViews(q, today),
      outcome: q.outcome ?? "en_attente",
      amount: q.outcome_amount,
      note: q.outcome_note,
      nextActionOn: q.next_action_on,
      action: updateQuoteOutcome.bind(null, q.id),
    })),
  ];
  // Offres et devis mêlés, du plus récent au plus ancien ; chaque lecture est limitée, la liste fusionnée aussi.
  cards.sort((a, b) => (b.sentAt ? Date.parse(b.sentAt) : 0) - (a.sentAt ? Date.parse(a.sentAt) : 0));
  const truncated = (sent?.length ?? 0) >= LIMIT || (quotes?.length ?? 0) >= LIMIT || cards.length > LIMIT;
  const items = cards.slice(0, LIMIT);

  const allColumns = OUTCOMES.map((o) => ({ ...o, items: items.filter((d) => d.outcome === o.code) }));
  // ?etape= : une seule colonne affichée (filtre d'affichage, les envois chargés ne changent pas).
  const stage = allColumns.find((c) => c.code === filters.etape);
  const columns = stage ? [stage] : allColumns;

  return (
    <div className="space-y-8 lg:space-y-10">
      <div className="space-y-5">
        <PageHeader
          title="Suivi"
          description="Notez à la main la suite donnée à chaque envoi : réponse, visite, devis, affaire gagnée ou perdue."
        />
        {companies.length > 0 && (
          <FilterTabs
            label="Filtrer par entreprise"
            tabs={[
              { href: filterHref(undefined, stage?.code), label: "Toutes les entreprises", active: !company },
              ...companies.map((c) => ({ href: filterHref(c.id, stage?.code), label: c.name, active: company?.id === c.id })),
            ]}
          />
        )}
      </div>

      {items.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Send aria-hidden />}
            title={company ? `Aucun envoi à suivre pour ${company.name}` : "Aucun envoi à suivre"}
            action={
              <ButtonLink href="/a-valider" size="sm">
                Ouvrir « À valider »
              </ButtonLink>
            }
          >
            Les e-mails et offres envoyés depuis la page « À valider » apparaissent ici, comme les devis sur plans envoyés au client.
          </EmptyState>
        </Panel>
      ) : (
        <div className="space-y-4">
          {/* Filtre par étape, avec le nombre d'envois de chaque étape. */}
          <FilterTabs
            label="Filtrer par étape"
            tabs={[
              { href: filterHref(company?.id), label: "Toutes les étapes", count: items.length, active: !stage },
              ...allColumns.map((c) => ({
                href: filterHref(company?.id, c.code),
                label: (
                  <>
                    <span className={cn("size-2 shrink-0 rounded-full", STAGE_DOTS[c.code])} aria-hidden />
                    {c.label}
                  </>
                ),
                count: c.items.length,
                active: stage?.code === c.code,
              })),
            ]}
          />
          {truncated && <p className="text-small text-muted">Les {LIMIT} envois les plus récents.</p>}

          {/* Colonnes empilées sur téléphone, sur deux colonnes sur tablette, côte à côte (défilement horizontal) sur grand écran.
              relative : les textes sr-only (en absolu) des colonnes hors de vue restent dans la zone qui défile, sans élargir la page. */}
          <div className="relative grid gap-4 md:grid-cols-2 lg:flex lg:items-start lg:overflow-x-auto lg:pb-2">
            {columns.map((column) => (
              <section
                key={column.code}
                id={column.code}
                aria-labelledby={`etape-${column.code}`}
                className={cn("min-w-0 scroll-mt-24 rounded-panel border border-line bg-surface", stage ? "md:col-span-2 lg:flex-1" : "lg:w-[18rem] lg:shrink-0")}
              >
                <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <h2 id={`etape-${column.code}`} className="flex min-w-0 items-center gap-2 font-display text-[15px] text-fg">
                    <span className={cn("size-2 shrink-0 rounded-full", STAGE_DOTS[column.code])} aria-hidden />
                    <span className="truncate">{column.label}</span>
                  </h2>
                  <span className="inline-grid h-6 min-w-6 place-items-center rounded-full bg-surface-2 px-2 text-micro font-semibold text-fg-2 tabular-nums">
                    {column.items.length}
                    <span className="sr-only"> {column.items.length > 1 ? "envois" : "envoi"}</span>
                  </span>
                </header>
                {column.items.length === 0 ? (
                  <p className="px-4 py-6 text-center text-small text-muted">Aucun envoi</p>
                ) : (
                  <ul className={cn(listClass, "lg:max-h-[70vh] lg:overflow-y-auto")}>
                    {column.items.map((d) => {
                      const open = !CLOSED_OUTCOMES.includes(d.outcome);
                      return (
                        <li key={d.key} className="min-w-0 space-y-2 px-4 py-3.5">
                          <Link href={d.href} className="line-clamp-2 text-[15px] font-medium text-fg hover:text-accent hover:underline">
                            {d.title}
                          </Link>
                          <Meta>
                            <MetaItem kind="company" wrap={d.group}>
                              {d.company}
                            </MetaItem>
                            <MetaItem kind="place">{d.place}</MetaItem>
                            <MetaItem kind="person" title="Client">
                              {d.client}
                            </MetaItem>
                            <MetaItem kind="date">{d.sentLabel}</MetaItem>
                            <MetaItem kind="email" title="Destinataire">
                              {d.recipient}
                            </MetaItem>
                          </Meta>
                          {d.accepted && (
                            <p className="flex items-start gap-1.5 text-small break-words text-success">
                              <CircleCheck className="mt-0.5 size-[15px] shrink-0" aria-hidden />
                              <span className="min-w-0">{d.accepted}</span>
                            </p>
                          )}
                          {d.views && (
                            <p className={cn("flex items-start gap-1.5 text-small", d.views.seen ? "font-medium text-fg-2" : "text-muted")}>
                              {d.views.seen ? (
                                <Eye className="mt-0.5 size-[15px] shrink-0 text-accent" aria-hidden />
                              ) : (
                                <EyeOff className="mt-0.5 size-[15px] shrink-0" aria-hidden />
                              )}
                              <span className="min-w-0">{d.views.text}</span>
                            </p>
                          )}
                          {(d.amount != null || d.nextActionOn) && (
                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                              {d.amount != null && <p className="font-semibold text-fg tabular-nums">{formatChf(d.amount)}</p>}
                              {d.nextActionOn &&
                                (open ? (
                                  <Deadline date={d.nextActionOn} label="Prochaine action" today={today} showDate />
                                ) : (
                                  <p className="text-small text-muted tabular-nums">Prochaine action le {shortDate(d.nextActionOn, today)}</p>
                                ))}
                            </div>
                          )}
                          {d.note && (
                            <p title={d.note} className="line-clamp-3 text-small whitespace-pre-line text-muted">
                              {d.note}
                            </p>
                          )}
                          <OutcomeForm
                            action={d.action}
                            title={d.title}
                            outcome={d.outcome}
                            amount={d.amount}
                            note={d.note}
                            nextActionOn={d.nextActionOn}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
