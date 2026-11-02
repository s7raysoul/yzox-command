import { zurichDate } from "@/agenda/time";
import { joinFr, ofName, shortCompanyName } from "@/app/(app)/tri/labels";
import { materialFor } from "@/brand/material";
import { addDays, daysBetween } from "@/documents/status";
import { relativeDateTime } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { GESTE_ORDER, type DayCountKey, type Geste, type GesteAction, type GesteKind, type TriDecision, type TriProgress } from "./types";

// Règles du plan du jour, sans accès à la base : progression du tri, textes de chaque chose à faire, classement, décompte.
// Lues par l'accueil, la mise en page (pastilles), l'alerte du matin et les tests.

/** Taille du lot du Tri : le patron trie au plus 20 chantiers par jour, le reste attend en réserve. */
export const TRI_BATCH = 20;

const TITLE_MAX = 70;
const OFFRE_PREFIX = "Préparez l'offre : ";

const weekdayFormat = new Intl.DateTimeFormat("fr-CH", { weekday: "long", timeZone: "UTC" });
const dayMonthFormat = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "UTC" });
const dayMonthYearFormat = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// Jours AAAA-MM-JJ lus à midi UTC : le jour ne bouge pas avec le fuseau du serveur.
function noon(day: string) {
  return new Date(`${day}T12:00:00Z`);
}

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function plural(count: number, one: string, many: string) {
  return count > 1 ? many : one;
}

/** « lundi 9 novembre », « lundi 1er mars 2027 » (l'année seulement si elle change ; Intl ajouterait une virgule). */
export function longWeekday(day: string, today: string) {
  const format = day.slice(0, 4) === today.slice(0, 4) ? dayMonthFormat : dayMonthYearFormat;
  return `${weekdayFormat.format(noon(day))} ${format.format(noon(day)).replace(/^1 /, "1er ")}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Tri

/**
 * Progression du Tri du jour : les 20 premiers chantiers (décidés aujourd'hui ou encore dans la file) forment le lot ;
 * une décision de plus compte en « extra », jamais au-delà de 20 dans la pastille.
 */
export function triProgress({
  decided,
  due,
  segments,
  closingSoon,
  missed,
  reserve,
  today,
  batch = TRI_BATCH,
}: {
  decided: number;
  due: number;
  segments: TriDecision[];
  closingSoon: number;
  missed: number;
  reserve: number;
  today: string;
  batch?: number;
}): TriProgress {
  const target = Math.min(batch, decided + due);
  const done = Math.min(decided, target);
  return {
    target,
    done,
    extra: Math.max(0, decided - target),
    remaining: target - done,
    segments: segments.slice(0, target),
    closingSoon,
    closingDay: weekdayFormat.format(noon(addDays(today, 2))).toLowerCase(),
    missedYesterday: missed,
    reserve,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Classement et décompte

/** Échéance en millisecondes (jour AAAA-MM-JJ ou instant) ; sans échéance, après toutes les autres. */
function dueTime(g: Geste) {
  if (!g.due) return Number.POSITIVE_INFINITY;
  const time = Date.parse(g.due.date.length === 10 ? `${g.due.date}T00:00:00Z` : g.due.date);
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

/**
 * Rang de la sorte, puis retard, montant HT décroissant, échéance la plus proche, événement le plus récent, et la clé pour
 * un ordre stable.
 */
export function orderGestures(list: Geste[]): Geste[] {
  const rank = (g: Geste) => GESTE_ORDER.indexOf(g.kind);
  const time = (g: Geste) => (g.eventAt ? Date.parse(g.eventAt) || 0 : 0);
  const due = (a: Geste, b: Geste) => {
    const [x, y] = [dueTime(a), dueTime(b)];
    return x === y ? 0 : x < y ? -1 : 1;
  };
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(b.late) - Number(a.late) ||
      b.sortAmount - a.sortAmount ||
      due(a, b) ||
      time(b) - time(a) ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
}

/**
 * Nombre de choses à faire (icône de l'application, alerte) : une par devis ou envoi signalé, plus une par chose groupée
 * (messages prêts, fiches à compléter, tri, relances, brouillons, documents).
 */
export function gestureCount(counts: Record<DayCountKey, number>, tri: Pick<TriProgress, "remaining">) {
  const individual =
    counts.g_client +
    counts.g_signe +
    counts.g_relu +
    counts.g_suivi +
    counts.g_sans_suite +
    counts.g_part_non_envoyee +
    counts.g_devis_pret +
    counts.g_offre_gardee;
  const grouped = [
    counts.ready_contacts > 0,
    counts.companies_incomplete > 0,
    tri.remaining > 0,
    counts.followups_to_validate > 0,
    counts.drafts_sendable > 0,
    counts.documents_expiring > 0,
  ].filter(Boolean).length;
  return individual + grouped;
}

// ---------------------------------------------------------------------------------------------------------------------
// Début des travaux

/**
 * Lundi de la semaine prochaine. Le dimanche, la semaine de travail qui commence le lendemain est encore « cette semaine » :
 * depuis le dimanche 1er novembre, la semaine prochaine commence le lundi 9 novembre.
 */
function nextMonday(day: string) {
  const weekday = noon(day).getUTCDay();
  return addDays(day, weekday === 0 ? 8 : 8 - weekday);
}

function addMonth(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  // Le 31 janvier donne le dernier jour de février, pas le 3 mars.
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date, last))).toISOString().slice(0, 10);
}

/** Dates proposées pour le début des travaux : la semaine prochaine, dans deux semaines, dans un mois (des lundis). */
export function startChoices(today: string): { date: string; label: string }[] {
  const next = nextMonday(today);
  const later = addDays(next, 7);
  const month = nextMonday(addMonth(today));
  return [
    { date: next, label: `Semaine prochaine (${longWeekday(next, today)})` },
    { date: later, label: `Dans deux semaines (${longWeekday(later, today)})` },
    { date: month, label: `Dans un mois (${longWeekday(month, today)})` },
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// Lignes lues en base (le minimum pour écrire chaque chose à faire)

/** Ligne de la fonction SQL day_gestures ; company_id nul possible pour une offre gardée sans entreprise (ref « projet »). */
export type GestureRow = {
  kind: string;
  ref: string;
  id: string;
  company_id: string | null;
  project_id: string | null;
  amount_ht: number | null;
  amount_ttc: number | null;
  due_on: string | null;
  event_at: string | null;
};

export type PlanCompany = {
  id: string;
  name: string;
  cfc_codes: string[];
  is_active: boolean;
  signatory_name: string | null;
  phone: string | null;
  email: string | null;
};

export type PlanQuote = {
  id: string;
  number: string;
  client_name: string | null;
  client_email: string | null;
  sent_to: string | null;
  client_phone: string | null;
  company_id: string;
  accepted_at: string | null;
  view_count: number;
  /** Postes enregistrés, lus seulement pour un devis prêt (postes sans prix). */
  positions?: unknown;
};

/** Envoi d'offre : title est le titre du projet (projectHeading). */
export type PlanEnvoi = { id: string; project_id: string; company_id: string; title: string };

/**
 * Appel d'offres gardé au Tri dont l'offre n'est pas partie : la décision (entreprises, date), le projet (titre et délai) et
 * ses brouillons encore ouverts (brouillon ou prêt).
 */
export type PlanKept = {
  project_id: string;
  company_ids: string[];
  decided_at: string;
  project: {
    title: string | null;
    description: string | null;
    nature: string | null;
    commune: string | null;
    offer_deadline: string | null;
    project_analyses?: { summary: string | null } | { summary: string | null }[] | null;
  };
  drafts: { id: string; company_id: string; status: string }[];
};

export type PlanMessage = { quote_id: string; kind: string; body: string | null; phone: string | null; created_at: string };

/** Message commun prêt : la fin de la fenêtre de son chantier, si elle est connue. */
export type PlanReady = { status: string; window: { date: string; label: "Fin d'enquête" | "Délai d'offre" } | null };

export type PlanDocument = { company_id: string; expired: boolean };

type Context = { today: string; companies: Map<string, PlanCompany> };

function companyRefs(ids: (string | null)[], ctx: Context): Geste["companies"] {
  return ids.flatMap((id) => {
    const c = id ? ctx.companies.get(id) : undefined;
    return c ? [{ id: c.id, name: c.name, material: materialFor(c.cfc_codes) }] : [];
  });
}

function quoteHref(quote: { id: string; company_id: string }) {
  return `/entreprises/${quote.company_id}/devis/${quote.id}`;
}

/**
 * Nom du client dans un titre : le nom saisi sur le devis, sinon « votre client ». L'adresse e-mail d'envoi (sent_to) n'y
 * est pas reprise : elle sert aux boutons « Écrire ».
 */
export function clientLabel(quote: { client_name: string | null }) {
  return quote.client_name?.replace(/\s+/g, " ").replace(/[\s-]+$/, "").trim() || "votre client";
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

function quoteMailHref(email: string, number: string) {
  return `mailto:${email}?subject=${encodeURIComponent(`Votre devis n° ${number}`)}`;
}

/** Appeler s'il y a un téléphone, sinon écrire s'il y a un e-mail, sinon ouvrir le devis ; le devis reste en second. */
function contactActions(quote: PlanQuote & { phone?: string | null }): { primary: GesteAction; secondary: GesteAction | null } {
  const open: GesteAction = { label: "Ouvrir le devis", href: quoteHref(quote) };
  const phone = quote.phone?.trim() || quote.client_phone?.trim();
  const email = quote.client_email?.trim() || quote.sent_to?.trim();
  if (phone) return { primary: { label: "Appeler", href: telHref(phone), kind: "tel" }, secondary: open };
  if (email) return { primary: { label: "Écrire", href: quoteMailHref(email, quote.number), kind: "mailto" }, secondary: open };
  return { primary: open, secondary: null };
}

function base(key: string, kind: Geste["kind"]): Omit<Geste, "title" | "shortLabel" | "detail" | "primary"> {
  return {
    key,
    kind,
    amount: null,
    sortAmount: 0,
    due: null,
    late: false,
    eventAt: null,
    companies: [],
    secondary: null,
    handleQuoteId: null,
    dismissQuoteId: null,
    tone: "neutral",
  };
}

function ht(value: number | null): Geste["amount"] {
  return value != null && value > 0 ? { value, tax: "HT" } : null;
}

/** « 1re consultation », « 3e consultation ». */
export function consultationLabel(count: number) {
  const n = Math.max(1, count);
  return `${n === 1 ? "1re" : `${n}e`} consultation`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Une fonction par sorte de chose à faire (textes du cahier des charges, § 5.1.3)

/** Libellés courts (alerte du matin) des choses à faire une par une : le singulier, et le pluriel pour les regrouper. */
const UNIT_LABELS = {
  question: ["une question de client", "questions de client"],
  version: ["une demande de nouvelle version", "demandes de nouvelle version"],
  signeDevis: ["un devis signé à planifier", "devis signés à planifier"],
  signeEnvoi: ["une affaire gagnée à planifier", "affaires gagnées à planifier"],
  relu: ["un devis relu par le client", "devis relus par vos clients"],
  suiviDevis: ["une relance de devis prévue", "relances de devis prévues"],
  suiviEnvoi: ["une action de suivi prévue", "actions de suivi prévues"],
  sansSuite: ["un devis sans suite", "devis sans suite"],
  part: ["une part de devis groupé à envoyer", "parts de devis groupé à envoyer"],
  devisPret: ["un devis prêt à envoyer", "devis prêts à envoyer"],
  offreGardee: ["une offre à préparer", "offres à préparer"],
} as const;

/** Question du client (ou demande de nouvelle version) encore ouverte sur un devis : une seule chose par devis. */
export function clientGeste(row: GestureRow, quote: PlanQuote, messages: PlanMessage[], ctx: Context): Geste {
  const open = [...messages].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const last = open[0];
  const client = clientLabel(quote);
  const questions = open.filter((m) => m.kind === "question");
  const when = relativeDateTime(last?.created_at ?? row.event_at ?? new Date().toISOString(), ctx.today);
  const common = {
    ...base(`client:devis:${quote.id}`, "client"),
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at ?? last?.created_at ?? null,
    companies: companyRefs([quote.company_id], ctx),
    handleQuoteId: quote.id,
    tone: "signal" as const,
  };
  if (questions.length === 0) {
    return {
      ...common,
      title: clip(`Préparez une nouvelle version pour ${client}`, TITLE_MAX),
      shortLabel: UNIT_LABELS.version[0],
      detail: `Le lien du devis n° ${quote.number} n'était plus valable, ${when}.`,
      primary: { label: "Ouvrir le devis", href: quoteHref(quote) },
    };
  }
  const phone = open.find((m) => m.phone?.trim())?.phone ?? null;
  const detail =
    open.length === 1
      ? `« ${clip(questions[0].body ?? "", 90)} » Question sur le devis n° ${quote.number}, ${when}.`
      : `${open.length} messages sur le devis n° ${quote.number}, le dernier ${when}.`;
  return {
    ...common,
    title: clip(`Répondez à ${client}`, TITLE_MAX),
    shortLabel: open.length > 1 ? `${open.length} messages de client` : UNIT_LABELS.question[0],
    detail,
    ...contactActions({ ...quote, phone }),
  };
}

/** Devis signé en ligne, noté gagné, ou envoi gagné, sans date de début des travaux. */
export function signeGeste(row: GestureRow, target: { quote?: PlanQuote; envoi?: PlanEnvoi }, ctx: Context): Geste {
  const when = relativeDateTime(row.event_at ?? new Date().toISOString(), ctx.today);
  const common = {
    ...base(`signe:${row.ref}:${row.id}`, "signe"),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([row.company_id], ctx),
    tone: "success" as const,
  };
  if (target.envoi) {
    return {
      ...common,
      title: clip(`Fixez le début des travaux : ${target.envoi.title}`, TITLE_MAX),
      shortLabel: UNIT_LABELS.signeEnvoi[0],
      detail: `Affaire notée gagnée ${when}.`,
      amount: ht(row.amount_ht),
      primary: { label: "Fixer le début", href: `/gagne/envoi/${row.id}` },
    };
  }
  const quote = target.quote!;
  const online = Boolean(quote.accepted_at);
  return {
    ...common,
    title: clip(`Fixez le début des travaux avec ${clientLabel(quote)}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.signeDevis[0],
    detail: online ? `Devis n° ${quote.number} signé ${when}.` : `Devis n° ${quote.number} noté gagné ${when}.`,
    amount: online && row.amount_ttc != null ? { value: row.amount_ttc, tax: "TTC" } : ht(row.amount_ht),
    primary: { label: "Fixer le début", href: `/gagne/devis/${row.id}` },
  };
}

function nextAction(row: GestureRow, today: string): Pick<Geste, "due" | "late"> {
  return row.due_on ? { due: { date: row.due_on, label: "Prochaine action" }, late: row.due_on < today } : { due: null, late: false };
}

/** Devis relu par le client ces 48 dernières heures, sans réponse : le bon moment pour l'appeler. */
export function reluGeste(row: GestureRow, quote: PlanQuote, ctx: Context): Geste {
  const client = clientLabel(quote);
  const when = relativeDateTime(row.event_at ?? new Date().toISOString(), ctx.today);
  return {
    ...base(`relu:devis:${quote.id}`, "relu"),
    ...nextAction(row, ctx.today),
    title: clip(quote.client_phone?.trim() ? `Rappelez ${client}` : `Relancez ${client}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.relu[0],
    detail: `Votre devis n° ${quote.number} a été relu ${when} (${consultationLabel(quote.view_count)}).`,
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([quote.company_id], ctx),
    tone: "signal",
    ...contactActions(quote),
  };
}

/** Prochaine action du suivi arrivée (ou passée), sur un devis ou un envoi d'offre. */
export function suiviGeste(row: GestureRow, target: { quote?: PlanQuote; envoi?: PlanEnvoi }, ctx: Context): Geste {
  const timing = nextAction(row, ctx.today);
  const common = {
    ...base(`suivi:${row.ref}:${row.id}`, "suivi"),
    ...timing,
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([row.company_id], ctx),
    tone: timing.late ? ("warning" as const) : ("neutral" as const),
  };
  if (target.envoi) {
    const company = ctx.companies.get(target.envoi.company_id)?.name ?? "l'entreprise";
    return {
      ...common,
      title: clip(`Faites le point : ${clip(target.envoi.title, 60)}`, TITLE_MAX),
      shortLabel: UNIT_LABELS.suiviEnvoi[0],
      detail: `Action prévue pour ${company}.`,
      primary: { label: "Ouvrir le suivi", href: `/projets/${target.envoi.project_id}/offre/${target.envoi.company_id}` },
    };
  }
  const quote = target.quote!;
  return {
    ...common,
    title: clip(`Relancez ${clientLabel(quote)}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.suiviDevis[0],
    detail: `Action prévue pour le devis n° ${quote.number}.`,
    ...contactActions(quote),
  };
}

/** Devis envoyé à l'étape « devis », sans prochaine action prévue : il risque d'être oublié. La feuille du Suivi s'ouvre. */
export function sansSuiteGeste(row: GestureRow, quote: PlanQuote, ctx: Context): Geste {
  const when = relativeDateTime(row.event_at ?? new Date().toISOString(), ctx.today);
  const noEmail = !quote.client_email?.trim() && !quote.sent_to?.trim();
  return {
    ...base(`sans_suite:devis:${quote.id}`, "sans_suite"),
    title: clip(`Donnez une suite au devis de ${clientLabel(quote)}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.sansSuite[0],
    detail: `Envoyé ${when}, sans prochaine action${noEmail ? " ni e-mail du client" : ""}.`,
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([quote.company_id], ctx),
    primary: { label: "Ouvrir le suivi", href: `/suivi?devis=${quote.id}` },
    secondary: { label: "Ouvrir le devis", href: quoteHref(quote) },
    tone: "warning",
  };
}

/** Postes sans prix d'un devis (« À chiffrer ») : ils restent hors du total. */
function unpricedCount(positions: unknown) {
  return (Array.isArray(positions) ? positions : []).filter((p) => p && typeof p === "object" && (p as { unit_price?: unknown }).unit_price == null).length;
}

/**
 * Devis prêt (lu par l'IA ou saisi), jamais envoyé : « Envoyez le devis de Jean-Pierre Kuntzer ». « Ne pas l'envoyer » le
 * retire (une variante « (copie) » ou un devis abandonné resteraient sinon 60 jours au plan du jour).
 */
export function devisPretGeste(row: GestureRow, quote: PlanQuote, ctx: Context): Geste {
  const missing = unpricedCount(quote.positions);
  const priceNote = missing > 0 ? ` ${missing} ${plural(missing, "poste sans prix", "postes sans prix")}.` : "";
  return {
    ...base(`devis_pret:devis:${quote.id}`, "devis_pret"),
    title: clip(`Envoyez le devis de ${clientLabel(quote)}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.devisPret[0],
    detail: `Devis n° ${quote.number} prêt, pas encore envoyé.${priceNote}`,
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([quote.company_id], ctx),
    primary: { label: "Ouvrir le devis", href: quoteHref(quote) },
    dismissQuoteId: quote.id,
    tone: missing > 0 ? "warning" : "neutral",
  };
}

/**
 * Appel d'offres gardé au Tri dont l'offre n'est pas partie : « Préparez l'offre : … ». Avec un brouillon commencé (son
 * entreprise est celle de la ligne), « Ouvrir le brouillon ». Jaune le jour du délai, orange de demain à J-7, jamais rouge
 * avant que le délai soit passé (la puce « Demain » est en jaune doux).
 */
export function offreGardeeGeste(row: GestureRow, kept: PlanKept, ctx: Context): Geste {
  const deadline = kept.project.offer_deadline;
  const days = deadline ? daysBetween(ctx.today, zurichDate(deadline)) : null;
  const started = row.company_id ? kept.drafts.find((d) => d.company_id === row.company_id) : undefined;
  const decided = relativeDateTime(kept.decided_at, ctx.today);
  const href = `/projets/${kept.project_id}`;
  return {
    ...base(`offre_gardee:projet:${kept.project_id}`, "offre_gardee"),
    // Titre du chantier à 60 caractères au plus (§ 6.1.2), et le tout à TITLE_MAX comme les autres choses à faire : la
    // coupe se fait une seule fois, entre deux mots.
    title: `${OFFRE_PREFIX}${displayHeading(kept.project, { max: Math.min(60, TITLE_MAX - OFFRE_PREFIX.length) })}`,
    shortLabel: UNIT_LABELS.offreGardee[0],
    detail: started ? `Gardé au tri ${decided}. Brouillon commencé, à compléter.` : `Gardé au tri ${decided}.`,
    due: deadline ? { date: deadline, label: "Délai d'offre" } : row.due_on ? { date: row.due_on, label: "Délai d'offre" } : null,
    eventAt: row.event_at,
    companies: companyRefs(kept.company_ids, ctx),
    primary: started
      ? { label: "Ouvrir le brouillon", href: `${href}/offre/${started.company_id}?depuis=accueil` }
      : { label: "Préparer l'offre", href: `${href}?depuis=accueil#offres` },
    tone: days === 0 ? "signal" : days != null && days >= 1 && days <= 7 ? "warning" : "neutral",
  };
}

/** Part d'un devis groupé jamais envoyée alors que les autres sont parties. */
export function partNonEnvoyeeGeste(row: GestureRow, quote: PlanQuote, ctx: Context): Geste {
  const company = ctx.companies.get(quote.company_id);
  const when = relativeDateTime(row.event_at ?? new Date().toISOString(), ctx.today);
  return {
    ...base(`part_non_envoyee:devis:${quote.id}`, "part_non_envoyee"),
    title: clip(`Envoyez la part ${company ? shortCompanyName(company.name) : "manquante"} du devis groupé`, TITLE_MAX),
    shortLabel: UNIT_LABELS.part[0],
    detail: `Les autres parts sont parties ${when}.`,
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([quote.company_id], ctx),
    primary: { label: "Ouvrir le devis", href: quoteHref(quote) },
    tone: "warning",
  };
}

const MISSING_LABELS = [
  ["signatory_name", "le signataire"],
  ["phone", "le téléphone"],
  ["email", "l'e-mail"],
] as const;

/** Fiches d'entreprises actives sans signataire, téléphone ou e-mail : les messages ne pourraient pas partir. */
export function miseEnRouteGeste(companies: PlanCompany[], ctx: Context): Geste | null {
  const incomplete = companies.filter((c) => c.is_active && MISSING_LABELS.some(([field]) => !c[field]?.trim()));
  if (incomplete.length === 0) return null;
  const missing = MISSING_LABELS.filter(([field]) => incomplete.some((c) => !c[field]?.trim())).map(([, label]) => label);
  const one = incomplete.length === 1 ? incomplete[0] : null;
  return {
    ...base("mise_en_route", "mise_en_route"),
    title: clip(one ? `Complétez la fiche ${ofName(one.name)}` : `Complétez les fiches de ${incomplete.length} entreprises`, TITLE_MAX),
    shortLabel: one ? "une fiche d'entreprise à compléter" : `${incomplete.length} fiches d'entreprise à compléter`,
    detail: `Il manque ${joinFr(missing)} : vos messages contiendraient « [à compléter] » et ne pourraient pas partir.`,
    companies: companyRefs(
      incomplete.map((c) => c.id),
      ctx,
    ),
    primary: one ? { label: "Compléter la fiche", href: `/entreprises/${one.id}#vitrine` } : { label: "Compléter les fiches", href: "/entreprises" },
    tone: "warning",
  };
}

/** Phrase du Tri : « Les plus urgents d'abord : 3 ferment d'ici mardi. Hier, 2 chantiers pertinents ont fermé sans décision. » */
export function triDetail(tri: TriProgress) {
  const parts = [];
  if (tri.closingSoon > 0) {
    parts.push(`Les plus urgents d'abord : ${tri.closingSoon} ${plural(tri.closingSoon, "ferme", "ferment")} d'ici ${tri.closingDay}.`);
  }
  if (tri.missedYesterday > 0) {
    const m = tri.missedYesterday;
    parts.push(`Hier, ${m} ${plural(m, "chantier pertinent a fermé", "chantiers pertinents ont fermé")} sans décision.`);
  }
  return parts.join(" ") || null;
}

/**
 * Ligne sous le mètre, la même sur l'accueil et dans le Tri : « 7 sur 20. Encore 13 pour finir les 20 du jour. », puis
 * « Les 20 du jour sont triés. Et 6 de plus. » ; rien pour un lot vide.
 */
export function triProgressSentence({ target, done, remaining, extra }: Pick<TriProgress, "target" | "done" | "remaining" | "extra">) {
  if (target === 0) return null;
  if (remaining > 0) return `${done} sur ${target}. Encore ${remaining} pour finir ${target > 1 ? `les ${target}` : "le chantier"} du jour.`;
  const finished = target > 1 ? `Les ${target} du jour sont triés.` : "Le chantier du jour est trié.";
  return extra > 0 ? `${finished} Et ${extra} de plus.` : finished;
}

/** Les chantiers du jour qui restent à trier (rien si le lot est fini ou vide). */
export function triGeste(tri: TriProgress): Geste | null {
  if (tri.remaining <= 0) return null;
  const title =
    tri.remaining === 1
      ? "Triez le dernier chantier du jour"
      : tri.done === 0
        ? `Triez les ${tri.remaining} chantiers du jour`
        : `Encore ${tri.remaining} chantiers à trier aujourd'hui`;
  return {
    ...base("tri", "tri"),
    title,
    shortLabel: `${tri.remaining} ${plural(tri.remaining, "chantier à trier", "chantiers à trier")}`,
    detail: triDetail(tri),
    primary: { label: tri.done > 0 ? "Reprendre le tri" : "Trier les chantiers", href: "/tri" },
    tone: "signal",
    tri,
  };
}

/** Jour de fermeture en mots : « aujourd'hui », « demain », « jeudi » dans la semaine, sinon « le 12 novembre ». */
function closingWords(date: string, today: string) {
  const days = daysBetween(today, date);
  if (days === 0) return "aujourd'hui";
  if (days === 1) return "demain";
  if (days > 1 && days < 7) return weekdayFormat.format(noon(date));
  return `le ${dayMonthFormat.format(noon(date)).replace(/^1 /, "1er ")}`;
}

/**
 * Messages communs prêts à partir (e-mail, courrier, appel). Urgent quand la fenêtre la plus proche ferme aujourd'hui ou
 * demain : il passe alors juste après les questions des clients.
 */
export function readyGeste(ready: PlanReady[], counts: Pick<Record<DayCountKey, number>, "ready_contacts" | "letters_to_post">, ctx: Context): Geste | null {
  const k = counts.ready_contacts;
  if (k <= 0) return null;
  const letters = counts.letters_to_post === k;
  const nearest = ready
    .map((r) => r.window)
    .filter((w): w is NonNullable<PlanReady["window"]> => w != null && w.date >= ctx.today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0];
  const urgent = nearest != null && nearest.date <= addDays(ctx.today, 1);
  const what = letters ? `${k} ${plural(k, "lettre", "lettres")}` : `${k} ${plural(k, "message commun", "messages communs")}`;
  const action = letters ? `Postez ${what}` : `Faites partir ${what}`;
  return {
    ...base(urgent ? "urgent" : "prets", urgent ? "urgent" : "prets"),
    title: urgent && letters ? `${action} avant demain` : action,
    shortLabel: letters ? `${what} à poster` : `${what} à envoyer`,
    detail: nearest ? `Le premier ferme ${closingWords(nearest.date, ctx.today)} (${nearest.label.toLowerCase()}).` : null,
    due: nearest ? { date: nearest.date, label: nearest.label } : null,
    primary: { label: "Ouvrir les messages", href: "/tri#prets" },
    tone: urgent ? (nearest.date === ctx.today ? "danger" : "warning") : "signal",
  };
}

/** Relances préparées (envois sans réponse, permis délivrés) qui attendent l'accord du patron. */
export function relancesGeste(count: number): Geste | null {
  if (count <= 0) return null;
  return {
    ...base("relances", "relances"),
    title: `Validez ${count} ${plural(count, "relance", "relances")}`,
    shortLabel: `${count} ${plural(count, "relance à valider", "relances à valider")}`,
    detail: "Envois restés sans réponse et permis délivrés. Rien ne part sans votre accord.",
    primary: { label: "Relire les relances", href: "/a-valider#relances" },
  };
}

/** Brouillons qui peuvent partir (day_counts.drafts_sendable, la seule définition, draft_readiness) : ils partent d'un geste. */
export function brouillonsGeste(count: number): Geste | null {
  if (count <= 0) return null;
  return {
    ...base("brouillons", "brouillons"),
    title: count > 1 ? `Relisez ${count} brouillons prêts à partir` : "Relisez 1 brouillon prêt à partir",
    shortLabel: `${count} ${plural(count, "brouillon à relire", "brouillons à relire")}`,
    detail: count > 1 ? "Destinataire connu : un geste chacun." : "Destinataire connu : un geste suffit.",
    primary: { label: "Relire", href: "/a-valider" },
  };
}

/** Attestations expirées ou qui expirent dans les 30 jours. */
export function documentsGeste(documents: PlanDocument[], ctx: Context): Geste | null {
  if (documents.length === 0) return null;
  const companyIds = [...new Set(documents.map((d) => d.company_id))];
  const k = documents.length;
  return {
    ...base("documents", "documents"),
    title: `Renouvelez ${k} ${plural(k, "document", "documents")}`,
    shortLabel: `${k} ${plural(k, "document à renouveler", "documents à renouveler")}`,
    detail: "Attestations expirées ou qui expirent dans les 30 jours.",
    companies: companyRefs(companyIds, ctx),
    primary:
      companyIds.length === 1
        ? { label: "Voir les documents", href: `/entreprises/${companyIds[0]}#documents` }
        : { label: "Voir les documents", href: "/entreprises" },
    tone: documents.some((d) => d.expired) ? "danger" : "warning",
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Assemblage

export type PlanInput = {
  today: string;
  counts: Record<DayCountKey, number>;
  rows: GestureRow[];
  companies: PlanCompany[];
  quotes: PlanQuote[];
  envois: PlanEnvoi[];
  /** Offres gardées au Tri (lignes « offre_gardee »). */
  kept?: PlanKept[];
  messages: PlanMessage[];
  ready: PlanReady[];
  documents: PlanDocument[];
  tri: TriProgress;
};

/** Toutes les choses à faire du jour, classées (la première est « Maintenant »). */
export function buildGestures(input: PlanInput): Geste[] {
  const ctx: Context = { today: input.today, companies: new Map(input.companies.map((c) => [c.id, c])) };
  const quotes = new Map(input.quotes.map((q) => [q.id, q]));
  const envois = new Map(input.envois.map((e) => [e.id, e]));
  const kept = new Map((input.kept ?? []).map((k) => [k.project_id, k]));
  const list: (Geste | null)[] = [];

  for (const row of input.rows) {
    if (row.ref === "projet") {
      const decision = kept.get(row.id);
      if (row.kind === "offre_gardee" && decision) list.push(offreGardeeGeste(row, decision, ctx));
      continue;
    }
    const quote = row.ref === "devis" ? quotes.get(row.id) : undefined;
    const envoi = row.ref === "envoi" ? envois.get(row.id) : undefined;
    if (!quote && !envoi) continue;
    switch (row.kind) {
      case "client":
        if (quote) list.push(clientGeste(row, quote, input.messages.filter((m) => m.quote_id === quote.id), ctx));
        break;
      case "signe":
        list.push(signeGeste(row, { quote, envoi }, ctx));
        break;
      case "relu":
        if (quote) list.push(reluGeste(row, quote, ctx));
        break;
      case "suivi":
        list.push(suiviGeste(row, { quote, envoi }, ctx));
        break;
      case "sans_suite":
        if (quote) list.push(sansSuiteGeste(row, quote, ctx));
        break;
      case "part_non_envoyee":
        if (quote) list.push(partNonEnvoyeeGeste(row, quote, ctx));
        break;
      case "devis_pret":
        if (quote) list.push(devisPretGeste(row, quote, ctx));
        break;
    }
  }

  list.push(
    readyGeste(input.ready, input.counts, ctx),
    miseEnRouteGeste(input.companies, ctx),
    triGeste(input.tri),
    relancesGeste(input.counts.followups_to_validate),
    brouillonsGeste(input.counts.drafts_sendable),
    documentsGeste(input.documents, ctx),
  );
  return orderGestures(list.filter((g): g is Geste => g != null));
}

const PLURAL_LABELS = new Map<string, string>(Object.values(UNIT_LABELS));

/** Pluriel d'une sorte mêlée (devis et envois, questions et demandes, plusieurs messages sur un devis). */
const MIXED_LABELS: Partial<Record<GesteKind, string>> = {
  client: "clients à qui répondre",
  signe: UNIT_LABELS.signeEnvoi[1],
  relu: UNIT_LABELS.relu[1],
  suivi: UNIT_LABELS.suiviEnvoi[1],
  sans_suite: UNIT_LABELS.sansSuite[1],
  part_non_envoyee: UNIT_LABELS.part[1],
  devis_pret: UNIT_LABELS.devisPret[1],
  offre_gardee: UNIT_LABELS.offreGardee[1],
};

/**
 * Libellés courts de l'alerte du matin à partir de la chose à faire n° from (la première est le titre de l'alerte) : les
 * choses d'une même sorte, voisines une fois classées, n'en font qu'un (« 2 devis signés à planifier »), max au plus.
 */
export function alertLabels(gestures: Geste[], from = 1, max = 2): string[] {
  const labels: string[] = [];
  let i = from;
  while (i < gestures.length && labels.length < max) {
    let j = i + 1;
    while (j < gestures.length && gestures[j].kind === gestures[i].kind) j++;
    const group = gestures.slice(i, j);
    const same = group.every((g) => g.shortLabel === group[0].shortLabel);
    const many = (same && PLURAL_LABELS.get(group[0].shortLabel)) || MIXED_LABELS[group[0].kind] || "choses à faire";
    labels.push(group.length === 1 ? group[0].shortLabel : `${group.length} ${many}`);
    i = j;
  }
  return labels;
}
