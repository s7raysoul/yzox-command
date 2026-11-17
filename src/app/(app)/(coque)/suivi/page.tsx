import type { SupabaseClient } from "@supabase/supabase-js";
import { ChevronRight, CircleCheck, Eye, EyeOff, Send } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { companyMarksFrom, type CompanyMark } from "@/brand/company-marks";
import type { Material } from "@/brand/material";
import { LIEN_TOUTES, entrepriseAffichee, entrepriseDuLien } from "@/companies/choix";
import { getChoix, getEntreprisesActives } from "@/companies/choix-serveur";
import { Avancement } from "@/components/ui/avancement";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Montant } from "@/components/ui/montant";
import { Notice } from "@/components/ui/notice";
import { PageCartouche, type CartoucheCell } from "@/components/ui/page-cartouche";
import { Panel, listClass } from "@/components/ui/panel";
import { Revele } from "@/components/ui/revele";
import { TO_SIGN_EMPTY, handedLine } from "@/components/ui/stakes";
import { round2, formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { CLOSED_OUTCOMES, type OutcomeState } from "@/offers/outcomes";
import { emptyStagesSentence, groupHeading, groupPipeline, lacksNextAction, type PipelineItem } from "@/offers/pipeline";
import { isSignedOnline, wonNet } from "@/quotes/amounts";
import { hasClientLink, isToSign, sentLabel } from "@/quotes/channel";
import { sigleDevis } from "@/quotes/sigle";
import { clientLabel } from "@/today/rules";
import { EntrepriseLien, LienToutes } from "@/app/(app)/shell/entreprise-choix";
import { ofName } from "@/lib/libelles";
import { updateOutcome, updateQuoteOutcome } from "@/app/(app)/_lettres/suivi-actions";
import { OutcomeSheetProvider, UpdateButton, type SheetItem } from "./outcome-sheet";
import { avancementDe } from "./stages";
import { lienDuDevis } from "@/quotes/lien-du-devis";

export const metadata: Metadata = { title: "Suivi des devis" };

const LIMIT = 500;

// Envoi d'offre ou de prise de contact ; un message commun (contact_id) porte ses entreprises et son canal.
const OFFER_COLUMNS =
  "id, kind, sent_at, sent_via, outcome, outcome_amount, outcome_note, outcome_updated_at, next_action_on, project_id, company_id, projects(title, description, nature, commune, canton, project_analyses(summary)), project_contacts(lead_company_id, company_ids, sent_via)";

// Devis sur plans envoyé au client : canal, jeton, versions et validité (« À signer »), montants acceptés, date du gain.
const QUOTE_COLUMNS =
  "id, number, title, client_name, version, sent_version, sent_at, sent_channel, accept_token_hash, accept_until, view_count, last_viewed_at, views_tracked_since, accepted_at, accepted_version, accepted_name, accepted_net, outcome, outcome_amount, outcome_note, outcome_updated_at, next_action_on, total, company_id, project_id, projects(commune, canton)";

/**
 * Messages communs envoyés au nom de cette entreprise par une autre, qui les a signés : leur ligne (celle de la signataire)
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

/** Entreprises d'un message commun, la signataire d'abord, les autres par nom court. */
function groupMembers(contact: { lead_company_id: string; company_ids: string[] }, marks: Map<string, CompanyMark>) {
  const others = contact.company_ids
    .filter((id) => id !== contact.lead_company_id)
    .flatMap((id) => marks.get(id) ?? [])
    .sort((a, b) => a.short.localeCompare(b.short, "fr"));
  const lead = marks.get(contact.lead_company_id);
  return [...(lead ? [lead] : []), ...others];
}

/** Date d'envoi d'une offre selon le canal : un message commun peut être parti par courrier ou par téléphone. */
function offerSentLabel(kind: string, sentVia: string | null | undefined, sentAt: string | null, today: string) {
  if (!sentAt) return kind;
  const day = shortDate(sentAt, today);
  if (sentVia === "courrier") return `Lettre postée le ${day}`;
  if (sentVia === "telephone") return `Appel le ${day}`;
  return `${kind} envoyée le ${day}`;
}

// Avant 3 jours, un devis pas encore ouvert n'est pas un signal : le client n'a peut-être pas encore lu ses e-mails.
const UNOPENED_AFTER_MS = 3 * 86_400_000;
// « Relus cette semaine » : comme day_stakes.read_week, consultés depuis 7 jours.
const READ_WEEK_MS = 7 * 86_400_000;

type QuoteViews = {
  sent_at: string | null;
  sent_channel: string | null;
  sent_version: number | null;
  accepted_at: string | null;
  accepted_version: number | null;
  outcome: string | null;
  view_count: number;
  last_viewed_at: string | null;
  views_tracked_since: string | null;
};

/**
 * Consultations du lien d'un devis encore en attente ; rien pour un devis sans lien (remis en main propre), accepté ou clos.
 * « Jamais ouvert » seulement pour un envoi suivi : avant la mise en service du suivi, une consultation n'était pas comptée.
 */
function quoteViews(q: QuoteViews, today: string): Row["views"] {
  if (!hasClientLink(q) || isSignedOnline(q) || (q.outcome && CLOSED_OUTCOMES.includes(q.outcome))) return null;
  if (q.view_count > 0) {
    const times = q.view_count > 1 ? `${q.view_count} fois` : "1 fois";
    return { text: q.last_viewed_at ? `Consulté ${times}, la dernière ${relativeDateTime(q.last_viewed_at, today)}` : `Consulté ${times}`, seen: true };
  }
  return q.views_tracked_since && q.sent_at && Date.now() - Date.parse(q.sent_at) > UNOPENED_AFTER_MS ? { text: "Jamais ouvert", seen: false } : null;
}

function viewedThisWeek(lastViewedAt: string | null) {
  return lastViewedAt != null && Date.now() - Date.parse(lastViewedAt) <= READ_WEEK_MS;
}

/** Instant du mois en cours, à l'heure de Zurich (comme day_stakes). */
function inMonth(iso: string | null, today: string) {
  return iso != null && todayZurich(new Date(iso)).slice(0, 7) === today.slice(0, 7);
}

const monthFormat = new Intl.DateTimeFormat("fr-CH", { month: "long", timeZone: "UTC" });

/** Ligne du suivi : un envoi d'offre (ou de prise de contact) ou un devis sur plans envoyé au client. */
type Row = PipelineItem & {
  /** Le mot de la prochaine action : « Relancer par courrier ou par téléphone » pour une lettre postée (aucune relance par e-mail). */
  actionLabel?: string;
  title: string;
  href: string;
  /** Sceaux : celui de l'entreprise, ou ceux d'un message commun (la signataire d'abord). */
  marks: { letters: string; material: Material }[];
  company: string | null;
  companyTitle: string | undefined;
  /** Message commun : « Message commun : FS Chauffage, FS Plâtrerie », affiché en entier (passe à la ligne). */
  group: boolean;
  number: string | null;
  client: string | null;
  place: string | null;
  sentAt: string | null;
  sentLabel: string | null;
  /** Devis envoyé avec son lien, en attente : « Consulté N fois, la dernière … », ou « Jamais ouvert » 3 jours après l'envoi. */
  views: { text: string; seen: boolean } | null;
  /** Devis accepté en ligne par le client : « Accepté en ligne par … le … ». */
  accepted: string | null;
  note: string | null;
  /** Devis signé en ligne : HT signé (accepted_net), que la feuille montre sans champ. */
  signedNet: number | null;
  projectId: string | null;
  /** Date du gain : signature en ligne, sinon passage noté à « Gagné ». */
  wonAt: string | null;
  /** Mêmes règles que day_stakes : signable en ligne maintenant, relu depuis 7 jours, remis en main propre en attente. */
  toSign: boolean;
  readWeek: boolean;
  handed: boolean;
  action: (prev: OutcomeState, formData: FormData) => Promise<OutcomeState>;
};

const VIEWS = ["a-signer", "relus", "sans-action", "gagne-mois"] as const;
type View = (typeof VIEWS)[number];

const EMPTY_VIEWS: Record<View, string> = {
  "a-signer": "Aucun devis signable en ligne.",
  relus: "Aucun devis relu cette semaine.",
  "sans-action": "Toutes vos affaires ont une prochaine action.",
  "gagne-mois": "Rien encore ce mois-ci.",
};

type Filters = { entreprise?: string | string[]; vue?: string; etape?: string; devis?: string; envoi?: string };

/** Adresse du Suivi ; lien : l'entreprise de l'adresse (« toutes » ou une active), gardée ; sans lien, le choix de l'appareil. */
function suiviHref({ lien, vue, etape }: { lien?: string; vue?: string | null; etape?: string | null }) {
  const params = new URLSearchParams();
  if (lien) params.set("entreprise", lien);
  if (vue) params.set("vue", vue);
  if (etape) params.set("etape", etape);
  const query = params.toString();
  return query ? `/suivi?${query}` : "/suivi";
}

function total(rows: Row[]) {
  return round2(rows.reduce((sum, row) => sum + (row.amount ?? 0), 0));
}

/** Texte d'une case « nombre » qui n'a pas de nombre (« Aucun devis signable en ligne ») : texte courant, pas chiffres de cote. */
function CellText({ children }: { children: React.ReactNode }) {
  return <span className="block text-body font-medium tracking-normal text-muted [font-stretch:100%]">{children}</span>;
}

/**
 * Ligne d'une affaire : titre (le seul lien d'ouverture), son avancement en cases, entreprise (ou sigle du devis), client et
 * commune ; le montant et la prochaine action à droite quand la ligne est large, sous le titre au téléphone ; l'envoi, les
 * consultations, l'acceptation et la note dessous.
 */
function SuiviRow({ row, today }: { row: Row; today: string }) {
  const open = !CLOSED_OUTCOMES.includes(row.outcome);
  // Devis : « FSP 2026-001 » nomme déjà l'entreprise par ses lettres ; ni sceau ni nom à côté (« [FSP] FSP 2026-001 »).
  const sigle = row.number ? sigleDevis(row.marks[0]?.letters ?? "", row.number) : null;
  const sheet: SheetItem = {
    key: row.key,
    title: row.title,
    outcome: row.outcome,
    amount: row.amount,
    signedNet: row.signedNet,
    note: row.note,
    nextActionOn: row.nextActionOn,
  };
  return (
    <li id={row.key} className="@container min-w-0 scroll-mt-24 px-5 py-4 lg:px-6">
      <div className="flex min-w-0 flex-col gap-2 @lg:flex-row @lg:items-start @lg:justify-between @lg:gap-6">
        <div className="min-w-0 space-y-1.5">
          <p className="line-clamp-2 font-medium text-fg">
            <Link href={row.href} className="hover:text-accent hover:underline">
              {row.title}
            </Link>
          </p>
          <Avancement {...avancementDe(row.outcome, row.kind)} />
          <Meta>
            {!sigle && (
              <MetaItem kind="company" marks={row.marks} title={row.companyTitle} wrap={row.group}>
                {row.company}
              </MetaItem>
            )}
            <MetaItem kind="reference" title={row.number ? `Devis n° ${row.number}${row.companyTitle ? `, ${row.companyTitle}` : ""}` : undefined}>
              {sigle}
            </MetaItem>
            <MetaItem kind="person" title="Client">
              {row.client}
            </MetaItem>
            <MetaItem kind="place">{row.place}</MetaItem>
          </Meta>
        </div>
        {(row.amount != null || row.nextActionOn) && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 @lg:flex-col @lg:items-end">
            <Montant value={row.amount} tax="HT" className="text-fg" />
            {row.nextActionOn &&
              (open ? (
                <Deadline date={row.nextActionOn} label={row.actionLabel ?? "Prochaine action"} kind="action" today={today} showDate />
              ) : (
                <span className="text-small text-muted tabular-nums">{row.actionLabel ?? "Prochaine action"} le {shortDate(row.nextActionOn, today)}</span>
              ))}
          </div>
        )}
      </div>
      <div className="mt-2 space-y-1">
        <Meta>
          <MetaItem kind="date">{row.sentLabel}</MetaItem>
          {row.views && (
            <MetaItem
              icon={row.views.seen ? <Eye className="text-fg-2" aria-hidden /> : <EyeOff aria-hidden />}
              className={row.views.seen ? "font-medium text-fg-2" : undefined}
            >
              {row.views.text}
            </MetaItem>
          )}
        </Meta>
        {row.accepted && (
          <p className="flex items-start gap-1.5 text-small break-words text-success">
            <CircleCheck className="mt-0.5 size-[15px] shrink-0" aria-hidden />
            <span className="min-w-0">{row.accepted}</span>
          </p>
        )}
        {row.note && (
          <p title={row.note} className="line-clamp-3 text-small whitespace-pre-line text-muted">
            {row.note}
          </p>
        )}
      </div>
      <div className="mt-3">
        <UpdateButton item={sheet} action={row.action} />
      </div>
    </li>
  );
}

/** Étape en cours (« Devis envoyé »…) : en-tête avec le total exact du groupe et son décompte, puis ses lignes. */
function StageGroup({ code, rows, today }: { code: string; rows: Row[]; today: string }) {
  const heading = groupHeading(code, rows);
  return (
    <Panel
      id={`etape-${code}`}
      flush
      title={heading.label}
      action={
        <span className="flex flex-wrap items-baseline justify-end gap-x-2">
          {/* Aucun montant noté dans le groupe : pas de « CHF 0 HT », qui se lirait comme des affaires à zéro franc. */}
          {rows.some((row) => row.amount != null) && <Montant value={heading.amount} tax="HT" size="l" className="text-fg" />}
          <span className="text-small text-muted">{heading.count}</span>
        </span>
      }
    >
      <ul className={listClass}>
        {rows.map((row) => (
          <SuiviRow key={row.key} row={row} today={today} />
        ))}
      </ul>
    </Panel>
  );
}

/**
 * Affaires closes (« Gagné », « Perdu ») : repliées, le décompte et le total exact sur la ligne du repli. Sans affaire, une
 * simple ligne (« Perdu : aucune affaire ») : un repli qui ne montrerait rien n'a pas lieu d'être.
 */
function ClosedGroup({
  code,
  label,
  rows,
  unit,
  empty,
  open,
  today,
}: {
  code: "gagne" | "perdu";
  label: string;
  rows: Row[];
  unit: [string, string];
  empty: string;
  open: boolean;
  today: string;
}) {
  if (rows.length === 0) {
    return (
      <p id={`etape-${code}`} className="flex min-h-14 items-center gap-2 rounded-panel border border-line bg-surface px-5 py-3 lg:px-6">
        <span className="min-w-0">
          <span className="font-display text-panel text-fg">{label}</span>
          <span className="text-small text-muted">{"\u00a0"}: {empty}</span>
        </span>
      </p>
    );
  }
  const amount = total(rows);
  return (
    <details id={`etape-${code}`} open={open} className="group scroll-mt-24 rounded-panel border border-line bg-surface">
      <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-panel px-5 py-3 focus-visible:outline-offset-[-2px] lg:px-6 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <ChevronRight className="size-4 shrink-0 text-muted group-open:rotate-90" aria-hidden />
          <span className="font-display text-panel text-fg">{label}</span>
          <span className="sr-only">{"\u00a0"}: </span>
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2">
          {amount > 0 && <Montant value={amount} tax="HT" size="l" className="text-fg" />}
          <span className="text-small text-muted">
            {formatCount(rows.length)} {unit[rows.length > 1 ? 1 : 0]}
          </span>
        </span>
      </summary>
      <ul className={cn(listClass, "border-t border-line")}>
        {rows.map((row) => (
          <SuiviRow key={row.key} row={row} today={today} />
        ))}
      </ul>
    </details>
  );
}

export default async function FollowUpPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const filters = await searchParams;
  const { supabase } = await requireUser();
  const today = todayZurich();
  const month = monthFormat.format(new Date(`${today}T12:00:00Z`));

  // Toutes les entreprises : sceaux et noms d'un message commun ou d'une affaire d'une entreprise inactive (une inactive
  // compte comme voisine). Entreprise montrée : celle du lien (?entreprise=), sinon celle de l'appareil.
  const [{ data: allCompanies }, actives, choix] = await Promise.all([
    supabase.from("companies").select("id, name, is_active, mark_letters, cfc_codes").order("name"),
    getEntreprisesActives(),
    getChoix(),
  ]);
  const marks = companyMarksFrom(allCompanies ?? []);
  const lien = entrepriseDuLien(filters.entreprise, actives);
  const entrepriseId = entrepriseAffichee(lien, choix?.id ?? null);
  const company = entrepriseId ? actives.find((c) => c.id === entrepriseId) : undefined;
  const view = VIEWS.find((code) => code === filters.vue) ?? null;
  const etape = filters.etape === "gagne" || filters.etape === "perdu" ? filters.etape : null;
  // Lien direct (?devis=<id>, ?envoi=<id>) : l'affaire voulue, ouverte si elle est dans la liste affichée.
  const wantedDevis = typeof filters.devis === "string" && UUID_RE.test(filters.devis) ? filters.devis.toLowerCase() : null;
  const wantedEnvoi = !wantedDevis && typeof filters.envoi === "string" && UUID_RE.test(filters.envoi) ? filters.envoi.toLowerCase() : null;

  let offersQuery = supabase
    .from("offer_drafts")
    .select(OFFER_COLUMNS)
    .eq("status", "envoye")
    // Message commun : une seule ligne, celle de l'entreprise signataire (les autres lignes suivent son résultat).
    .eq("group_member", false)
    .order("sent_at", { ascending: false, nullsFirst: false })
    .limit(LIMIT);
  // Devis sur plans envoyés au client : même suivi que les offres (une entreprise inactive reste sous « Toutes les entreprises »).
  let quotesQuery = supabase.from("quotes").select(QUOTE_COLUMNS).not("sent_at", "is", null).order("sent_at", { ascending: false }).limit(LIMIT);
  if (company) {
    offersQuery = offersQuery.eq("company_id", company.id);
    quotesQuery = quotesQuery.eq("company_id", company.id);
  }
  // Avec une entreprise, l'affaire d'un lien direct est lue en même temps que la liste : si elle est d'une autre entreprise,
  // la page le dit au lieu de ne rien ouvrir.
  const [{ data: sent }, { data: quotes }, joined, wantedAffaire] = await Promise.all([
    offersQuery,
    quotesQuery,
    company ? joinedMessages(supabase, company.id) : [],
    !company
      ? null
      : wantedDevis
        ? supabase
            .from("quotes")
            .select("company_id")
            .eq("id", wantedDevis)
            .not("sent_at", "is", null)
            .maybeSingle()
            .then(({ data }) => (data ? { companyId: data.company_id, companyIds: [data.company_id] } : null))
        : wantedEnvoi
          ? supabase
              .from("offer_drafts")
              .select("company_id, project_contacts(company_ids)")
              .eq("id", wantedEnvoi)
              .eq("status", "envoye")
              .maybeSingle()
              .then(({ data }) => (data ? { companyId: data.company_id, companyIds: data.project_contacts?.company_ids ?? [data.company_id] } : null))
          : null,
  ]);
  const offers = [...new Map([...(sent ?? []), ...joined].map((d) => [d.id, d])).values()];

  const rows: Row[] = [
    ...offers.map((d): Row => {
      const kind = d.kind === "offre" ? "Offre" : "Prise de contact";
      const contact = d.project_contacts && d.project_contacts.company_ids.length > 1 ? d.project_contacts : null;
      const members = contact ? groupMembers(contact, marks) : [marks.get(d.company_id)].flatMap((m) => m ?? []);
      const names = members.map((m) => m.short).join(", ");
      return {
        key: `envoi-${d.id}`,
        kind: "envoi",
        title: d.projects ? displayHeading(d.projects, { fallback: "Projet" }) : "Projet",
        href: `/projets/${d.project_id}/offre/${d.company_id}?depuis=suivi`,
        marks: members.map((m) => ({ letters: m.letters, material: m.material })),
        company: contact ? `Message commun : ${names}` : names || null,
        companyTitle: members.map((m) => m.name).join(", ") || undefined,
        group: !!contact,
        number: null,
        client: null,
        place: d.projects?.commune?.trim() || null,
        sentAt: d.sent_at,
        // Une lettre par entreprise postée porte elle-même « par courrier » (sent_via).
        sentLabel: offerSentLabel(kind, d.sent_via ?? d.project_contacts?.sent_via, d.sent_at, today),
        ...(d.sent_via === "courrier" ? { actionLabel: "Relancer par courrier ou par téléphone" } : {}),
        views: null,
        accepted: null,
        outcome: d.outcome ?? "en_attente",
        amount: d.outcome_amount,
        note: d.outcome_note,
        nextActionOn: d.next_action_on,
        signedNet: null,
        projectId: d.project_id,
        wonAt: d.outcome === "gagne" ? d.outcome_updated_at : null,
        toSign: false,
        readWeek: false,
        handed: false,
        action: updateOutcome.bind(null, d.id),
      };
    }),
    ...(quotes ?? []).map((q): Row => {
      const mark = marks.get(q.company_id);
      const toSign = isToSign(q, today);
      return {
        key: `devis-${q.id}`,
        kind: "devis",
        title: q.title,
        href: lienDuDevis(q.id, "suivi"),
        marks: mark ? [{ letters: mark.letters, material: mark.material }] : [],
        company: mark?.short ?? null,
        companyTitle: mark?.name,
        group: false,
        number: q.number || null,
        // « Jean-Pierre Kuntzer » et non « Jean-Pierre Kuntzer - » ; rien si le client n'est pas nommé.
        client: q.client_name && /[^\s-]/.test(q.client_name) ? clientLabel(q) : null,
        place: q.projects?.commune?.trim() || null,
        sentAt: q.sent_at,
        sentLabel: sentLabel(q, today),
        views: quoteViews(q, today),
        // Signature d'une version précédente (devis rouvert puis renvoyé) : le devis attend une nouvelle signature.
        accepted: isSignedOnline(q)
          ? `Accepté en ligne${q.accepted_name ? ` par ${q.accepted_name}` : ""} le ${shortDate(q.accepted_at, today)}`
          : null,
        outcome: q.outcome ?? "en_attente",
        // HT de l'affaire : signé en ligne, sinon noté dans le suivi, sinon le total du devis.
        amount: wonNet(q),
        note: q.outcome_note,
        nextActionOn: q.next_action_on,
        signedNet: isSignedOnline(q) ? wonNet(q) : null,
        projectId: q.project_id,
        wonAt: q.outcome === "gagne" ? (q.accepted_at ?? q.outcome_updated_at) : null,
        toSign,
        readWeek: toSign && viewedThisWeek(q.last_viewed_at),
        handed: q.sent_channel === "main_propre" && q.outcome === "devis" && !isSignedOnline(q),
        action: updateQuoteOutcome.bind(null, q.id),
      };
    }),
  ];
  // Offres et devis mêlés, du plus récent au plus ancien ; chaque lecture est limitée, la liste fusionnée aussi.
  rows.sort((a, b) => (b.sentAt ? Date.parse(b.sentAt) : 0) - (a.sentAt ? Date.parse(a.sentAt) : 0));
  const truncated = (sent?.length ?? 0) >= LIMIT || (quotes?.length ?? 0) >= LIMIT || rows.length > LIMIT;
  const items = rows.slice(0, LIMIT);

  // Gagné ce mois (day_stakes) : un devis à sa signature, sinon au résultat noté ; un envoi, sauf si un devis gagné du même
  // projet compte déjà ce mois.
  const wonQuoteProjects = new Set(items.flatMap((r) => (r.kind === "devis" && inMonth(r.wonAt, today) && r.projectId ? [r.projectId] : [])));
  const wonThisMonth = (r: Row) => inMonth(r.wonAt, today) && (r.kind === "devis" || !r.projectId || !wonQuoteProjects.has(r.projectId));
  const filtersByView: Record<View, (r: Row) => boolean> = {
    "a-signer": (r) => r.toSign,
    relus: (r) => r.readWeek,
    "sans-action": lacksNextAction,
    "gagne-mois": wonThisMonth,
  };

  const toSign = items.filter((r) => r.toSign);
  const handed = items.filter((r) => r.handed);
  const lacking = items.filter(lacksNextAction);
  const wonMonth = items.filter(wonThisMonth);

  // Cases du cartouche : filtres ?vue= (la case active rend tout ; une case à 0 n'est pas un lien).
  const base = { lien: lien ?? undefined };
  const caseHref = (code: View, count: number) => (count > 0 ? suiviHref(view === code ? base : { ...base, vue: code }) : undefined);
  const cells: CartoucheCell[] = [
    {
      label: "À signer",
      value: toSign.length > 0 ? <Montant value={total(toSign)} tax="HT" size="cartouche" round /> : <CellText>{TO_SIGN_EMPTY}</CellText>,
      // Comme Stakes : sans devis signable, les devis remis en main propre qui attendent sont dits, en lien vers leur ligne.
      sub:
        toSign.length > 0 ? (
          `${formatCount(toSign.length)} devis`
        ) : handed.length > 0 ? (
          <Link href={`${suiviHref(base)}#${handed.length === 1 ? handed[0].key : "etape-devis"}`} className="text-accent hover:underline">
            {handedLine(handed.length)}
          </Link>
        ) : null,
      href: caseHref("a-signer", toSign.length),
      active: view === "a-signer",
    },
    {
      label: "Sans prochaine action",
      value: formatCount(lacking.length),
      sub: lacking.length > 1 ? "affaires" : "affaire",
      href: caseHref("sans-action", lacking.length),
      active: view === "sans-action",
    },
    {
      label: `Gagné en ${month}`,
      value: wonMonth.length > 0 ? <Montant value={total(wonMonth)} tax="HT" size="cartouche" round /> : <CellText>Rien encore ce mois-ci</CellText>,
      sub: wonMonth.length > 0 ? `${formatCount(wonMonth.length)} ${wonMonth.length > 1 ? "chantiers" : "chantier"}` : null,
      href: caseHref("gagne-mois", wonMonth.length),
      active: view === "gagne-mois",
    },
  ];
  const viewLabels: Record<View, string> = {
    "a-signer": "À signer",
    relus: "Relus cette semaine",
    "sans-action": "Sans prochaine action",
    "gagne-mois": `Gagné en ${month}`,
  };

  const shown = view ? items.filter(filtersByView[view]) : items;
  const { groups, won, lost } = groupPipeline(shown);
  const emptySentence = view ? null : emptyStagesSentence(groups.filter((g) => g.items.length === 0).map((g) => g.code));

  // Lien direct : seulement une affaire de la liste affichée ; une affaire close ouvre son repli.
  const wanted = wantedDevis ? `devis-${wantedDevis}` : wantedEnvoi ? `envoi-${wantedEnvoi}` : null;
  const openKey = wanted && shown.some((r) => r.key === wanted) ? wanted : null;
  // Affaire d'une autre entreprise (règles « devis » et « envoi » : ni la sienne, ni un message commun qui la compte).
  const ailleurs =
    company && wantedAffaire && !items.some((r) => r.key === wanted) && !wantedAffaire.companyIds.includes(company.id)
      ? (marks.get(wantedAffaire.companyId)?.short ?? null)
      : null;
  const sansLien = suiviHref({ vue: view, etape });

  return (
    <Revele>
      <div className="space-y-6 lg:space-y-8">
        <PageCartouche
          title="Suivi"
          label="Le suivi en chiffres"
          cells={cells}
          view={view ? { label: viewLabels[view], clearHref: suiviHref(base) } : undefined}
          help="Notez à la main la suite donnée à chaque envoi et à chaque devis : réponse, visite, devis, affaire gagnée ou perdue."
          below={
            lien || (company && ailleurs) ? (
              <>
                {lien && <EntrepriseLien lien={lien} sansLien={sansLien} />}
                {company && ailleurs && (
                  <div className="space-y-2">
                    <Notice>
                      Cette affaire est celle {ofName(ailleurs)}{"\u00a0"}: elle n&apos;est pas dans la liste {ofName(company.short)}.
                    </Notice>
                    <LienToutes />
                  </div>
                )}
              </>
            ) : undefined
          }
        />

        {items.length === 0 ? (
          <Panel>
            <EmptyState
              icon={<Send aria-hidden />}
              title={company ? `Aucun envoi à suivre pour ${company.name}` : "Aucun envoi à suivre"}
              action={
                <>
                  <ButtonLink href="/a-valider" size="sm">
                    Ouvrir « À valider »
                  </ButtonLink>
                  {company && (
                    // Même liste pour toutes les entreprises, par le lien : le choix de l'appareil ne change pas.
                    <ButtonLink href={suiviHref({ lien: LIEN_TOUTES, vue: view, etape })} size="sm" variant="ghost">
                      Voir toutes les entreprises
                    </ButtonLink>
                  )}
                </>
              }
            >
              Les e-mails et offres envoyés depuis la page « À valider » apparaissent ici, comme les devis sur plans envoyés au client.
              {company && ` Dans la liste ${ofName(company.short)}.`}
            </EmptyState>
          </Panel>
        ) : (
          <OutcomeSheetProvider today={today} openKey={openKey}>
            <div className="space-y-4">
              {truncated && <p className="text-small text-muted">Les {LIMIT} envois les plus récents.</p>}
              {view && shown.length === 0 && (
                <Panel>
                  <p className="text-center text-small text-muted">{EMPTY_VIEWS[view]}</p>
                </Panel>
              )}
              {groups
                .filter((group) => group.items.length > 0)
                .map((group) => (
                  <StageGroup key={group.code} code={group.code} rows={group.items} today={today} />
                ))}
              {emptySentence && <p className="text-small text-muted">{emptySentence}</p>}
              {(!view || (view === "gagne-mois" && won.length > 0)) && (
                <ClosedGroup
                  code="gagne"
                  label={view === "gagne-mois" ? viewLabels["gagne-mois"] : "Gagné"}
                  rows={won}
                  unit={["chantier", "chantiers"]}
                  empty="aucun chantier"
                  open={etape === "gagne" || view === "gagne-mois" || won.some((r) => r.key === openKey)}
                  today={today}
                />
              )}
              {!view && (
                <ClosedGroup
                  code="perdu"
                  label="Perdu"
                  rows={lost}
                  unit={["affaire", "affaires"]}
                  empty="aucune affaire"
                  open={etape === "perdu" || lost.some((r) => r.key === openKey)}
                  today={today}
                />
              )}
            </div>
          </OutcomeSheetProvider>
        )}
      </div>
    </Revele>
  );
}
