import { ofName, shortCompanyName } from "@/lib/libelles";
import { materialFor } from "@/brand/material";
import { manquesFiche, manquesTexte } from "@/companies/fiche";
import type { BandeTon } from "@/components/ui/bande";
import { addDays, daysBetween } from "@/documents/status";
import { readContactContent, sentTexts } from "@/contacts/content";
import type { Json } from "@/lib/database.types";
import { relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { echeance } from "@/lib/temps";
import { formatCount } from "@/estimates/numbers";
import { passagesACompleter } from "@/offers/holes";
import { phraseFeuille } from "@/offers/readiness";
import { sigleDevis } from "@/quotes/sigle";
import { TRI_BATCH } from "@/triage/config";
import { triageAViser } from "@/triage/liasses";
import { DAY_COUNT_KEYS, GESTE_ORDER, type DayCountKey, type Geste, type GesteAction, type GesteKind, type TriDecision, type TriProgress } from "./types";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { lienDeLaLettre } from "@/lettres/lien-de-la-lettre";

// Règles du plan du jour, sans accès à la base : progression du tri, textes de chaque chose à faire, classement, décompte.
// Lues par l'accueil, la mise en page (pastilles), l'alerte du matin et les tests.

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
 * Progression du Tri du jour : les 20 premières cartes (décidées aujourd'hui ou encore dans la pile) forment le lot ;
 * une décision de plus compte en « extra », jamais au-delà de 20 dans la pastille. Les liasses sont comptées à part
 * (triFromCounts, src/today/plan.ts) : ici, liasses vaut 0.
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
    liasses: 0,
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
 * (messages prêts sans trou, feuille des entreprises, tri, relances, lettres prêtes, questions prêtes, documents).
 */
export function gestureCount(counts: Record<DayCountKey, number>) {
  return chosesHorsTri(counts) + (triageAViser(counts).total > 0 ? 1 : 0);
}

/**
 * Les choses à faire de gestureCount sans le Tri (l'ancienne file) : les gestes un par un (clients, signés, relus, suivis,
 * devis prêts…) et les lettres, questions, relances, messages et documents à valider. La pastille de l'icône (lot 13) les
 * garde telles quelles et remplace le Tri par les nouveaux avis forts du matin (src/today/nombres-du-matin.ts).
 */
export function chosesHorsTri(counts: Record<DayCountKey, number>) {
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
    counts.contacts_ready_clean > 0,
    counts.companies_sheet_incomplete > 0,
    counts.followups_to_validate > 0,
    counts.drafts_letters_ready > 0,
    counts.drafts_questions_ready > 0,
    counts.documents_expiring > 0,
  ].filter(Boolean).length;
  return individual + grouped;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ailleurs : ce que le choix d'une entreprise cache

/**
 * Ce qui attend les autres entreprises : toutes − entreprise, clé par clé (exact : la portée est une partie de toutes, cahier
 * v3.5 § 2.4), avec les règles de gestureCount. Jamais gestureCount(toutes) − gestureCount(x) : les choses groupées y
 * cacheraient celles des autres, et triageAViser n'étant pas croissant, la différence pourrait devenir négative.
 */
export function ailleursDe(toutes: Record<DayCountKey, number>, x: Record<DayCountKey, number>): { choses: number; clients: number } {
  const d = Object.fromEntries(DAY_COUNT_KEYS.map((k) => [k, Math.max(0, toutes[k] - x[k])])) as Record<DayCountKey, number>;
  const individuels = d.g_client + d.g_signe + d.g_relu + d.g_suivi + d.g_sans_suite + d.g_part_non_envoyee + d.g_devis_pret + d.g_offre_gardee;
  const groupes =
    [
      d.contacts_ready_clean,
      d.companies_sheet_incomplete,
      d.followups_to_validate,
      d.drafts_letters_ready,
      d.drafts_questions_ready,
      d.documents_expiring,
    ].filter((n) => n > 0).length +
    // Le Tri ne compte ailleurs que si la liste de toutes en a un geste (lot de 20 pas fini) et qu'un chantier du jour n'est pas de x.
    (triageAViser(toutes).total > 0 && d.triage_due > 0 ? 1 : 0);
  return { choses: individuels + groupes, clients: d.g_client };
}

const NB = " ";
const AFFICHER_TOUTES = "Afficher toutes les entreprises";

/**
 * Rangée « Ailleurs » de l'accueil : texte court (téléphone et petit ordinateur), texte long (dès 1280 px et info-bulle), et
 * ce que le lecteur d'écran lit avant et après le texte affiché (le nom lu contient ainsi le texte visible, court ou long).
 * nom : nom court de l'entreprise choisie. On n'y écrit jamais « rien ne vous attend » : les échéances d'ailleurs sont dans
 * « Cette semaine ».
 */
export function ailleursTextes(
  nom: string,
  { choses, clients }: { choses: number; clients: number },
): { court: string; long: string; luAvant: string; luApres: string } {
  const textes = (court: string, phrase: string) => ({
    court,
    long: `Pour ${nom}. ${phrase}`,
    luAvant: `Vous travaillez pour ${nom}.`,
    luApres: AFFICHER_TOUTES,
  });
  if (choses <= 0) return textes("Ailleurs, rien à faire pour l'instant", "Ailleurs, rien à faire pour l'instant.");
  const n = `${formatCount(choses)} ${plural(choses, "chose", "choses")}`;
  if (clients <= 0) return textes(`Ailleurs${NB}: ${n} à faire`, `Ailleurs${NB}: ${n} à faire pour d'autres entreprises.`);
  const k = formatCount(clients);
  return textes(
    `Ailleurs${NB}: ${n}, dont ${k} ${plural(clients, "client", "clients")}`,
    `Ailleurs${NB}: ${n} à faire pour d'autres entreprises, dont ${k} ${plural(clients, "client qui attend", "clients qui attendent")} une réponse.`,
  );
}

/** Titre de « Journée bouclée » : « Journée bouclée », ou « Journée bouclée pour MS Charpente » (nom court du choix). */
export function journeeBoucleeTitre(nom: string | null): string {
  return nom ? `Journée bouclée pour ${nom}` : "Journée bouclée";
}

/**
 * Ligne « Ailleurs » des échéances : « Cette semaine » de l'accueil (semaine) et la description de l'Agenda (jours60) ; null
 * si n = 0. aujourdhui : celles du jour, dites à part (rouge : le mot « aujourd'hui », la seule part rouge de la ligne).
 */
export function ailleursEcheances(
  n: number,
  aujourdhui: number,
  periode: "semaine" | "jours60",
): { avant: string; rouge: string | null; apres: string } | null {
  if (n <= 0) return null;
  const echeances = `${formatCount(n)} ${plural(n, "échéance", "échéances")}`;
  const phrase =
    periode === "semaine"
      ? `Ailleurs${NB}: ${echeances} cette semaine pour d'autres entreprises`
      : `Ailleurs${NB}: ${echeances} pour d'autres entreprises dans ces 60 jours`;
  if (aujourdhui <= 0) return { avant: `${phrase}.`, rouge: null, apres: "" };
  return { avant: `${phrase}, dont ${formatCount(aujourdhui)} `, rouge: "aujourd'hui", apres: "." };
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
  base_locality: string | null;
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
/** kind : « offre » ou « prise_de_contact » (offer_drafts.kind), pour mener à la page de l'offre ou de la lettre. */
export type PlanEnvoi = { id: string; kind: string; project_id: string; company_id: string; title: string };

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

/** letters : lettres du sceau de chaque entreprise (companyMarksFrom), pour le sigle des devis. */
type Context = { today: string; companies: Map<string, PlanCompany>; letters: ReadonlyMap<string, string> };

function companyRefs(ids: (string | null)[], ctx: Context): Geste["companies"] {
  return ids.flatMap((id) => {
    const c = id ? ctx.companies.get(id) : undefined;
    return c ? [{ id: c.id, name: c.name, material: materialFor(c.cfc_codes) }] : [];
  });
}

// Liens de l'accueil vers une fiche qui sait revenir (décision 7b) : le retour mène à l'accueil.
function quoteHref(quote: { id: string; company_id: string }) {
  return lienDuDevis(quote.id, "accueil");
}

/** « MS 2026-002 » (sigle du sceau de l'entreprise) ; sans sceau connu, « n° 2026-002 ». */
function devisRef(quote: Pick<PlanQuote, "company_id" | "number">, ctx: Context) {
  const letters = ctx.letters.get(quote.company_id);
  return letters ? sigleDevis(letters, quote.number) : `n° ${quote.number}`;
}

const PASSE = { "Délai d'offre": "Délai d'offre passé", "Fin d'enquête": "Enquête close" } as const;

/** Échéance d'une fenêtre (délai d'offre, fin d'enquête), avec son libellé du passé (lexique du cahier, § 1.4). */
function fenetre(date: string, label: keyof typeof PASSE): NonNullable<Geste["due"]> {
  return { date, label, kind: "fenetre", passe: PASSE[label] };
}

/** Ton d'une échéance : rouge le jour même (ou en retard, pour une action), encre fine de 1 à 7 jours, rien au-delà. */
function toneOf(date: string | null | undefined, today: string, { retard = false } = {}): Geste["tone"] {
  const e = echeance(date, today);
  if (e === "jour" || (retard && e === "passe")) return "jour";
  return e === "semaine" ? "bientot" : "neutre";
}

/** Jour d'un instant, sans l'heure : « aujourd'hui », « hier », « le 30 oct. » (détail court sous le sigle du devis). */
function jourDe(iso: string, today: string) {
  const days = daysBetween(today, todayZurich(new Date(iso)));
  return days === 0 ? "aujourd'hui" : days === -1 ? "hier" : `le ${shortDate(iso, today)}`;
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
    tone: "neutre",
    devisRef: null,
    devisHref: null,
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
// Une fonction par sorte de chose à faire (textes des cahiers des charges, v3.2 § 5.1.3 et v3.4 § 11.2)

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
  const ref = devisRef(quote, ctx);
  // Une question n'est ni un jour ni un trou : pas de rouge (décision 3) ; sa place en tête du classement suffit.
  const common = {
    ...base(`client:devis:${quote.id}`, "client"),
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at ?? last?.created_at ?? null,
    companies: companyRefs([quote.company_id], ctx),
    handleQuoteId: quote.id,
    devisRef: ref,
    devisHref: quoteHref(quote),
  };
  if (questions.length === 0) {
    return {
      ...common,
      title: clip(`Préparez une nouvelle version pour ${client}`, TITLE_MAX),
      shortLabel: UNIT_LABELS.version[0],
      detail: `Le lien du devis ${ref} n'était plus valable, ${when}.`,
      primary: { label: "Ouvrir le devis", href: quoteHref(quote) },
    };
  }
  const phone = open.find((m) => m.phone?.trim())?.phone ?? null;
  const detail =
    open.length === 1
      ? `« ${clip(questions[0].body ?? "", 90)} » Question sur le devis ${ref}, ${when}.`
      : `${open.length} messages sur le devis ${ref}, le dernier ${when}.`;
  return {
    ...common,
    title: clip(`Répondez à ${client}`, TITLE_MAX),
    shortLabel: open.length > 1 ? `${open.length} messages de client` : UNIT_LABELS.question[0],
    detail,
    ...contactActions({ ...quote, phone }),
  };
}

/** Devis signé en ligne, noté gagné, ou envoi gagné, sans date de début des travaux. Toujours le HT (décision 7g). */
export function signeGeste(row: GestureRow, target: { quote?: PlanQuote; envoi?: PlanEnvoi }, ctx: Context): Geste {
  const at = row.event_at ?? new Date().toISOString();
  const when = relativeDateTime(at, ctx.today);
  const common = {
    ...base(`signe:${row.ref}:${row.id}`, "signe"),
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([row.company_id], ctx),
    tone: "gagne" as const,
  };
  if (target.envoi) {
    return {
      ...common,
      title: clip(`Fixez le début des travaux : ${target.envoi.title}`, TITLE_MAX),
      shortLabel: UNIT_LABELS.signeEnvoi[0],
      detail: `Affaire notée gagnée ${when}.`,
      primary: { label: "Fixer le début", href: lienDeLaLettre(target.envoi, "accueil") },
    };
  }
  const quote = target.quote!;
  const ref = devisRef(quote, ctx);
  return {
    ...common,
    title: clip(`Fixez le début des travaux avec ${clientLabel(quote)}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.signeDevis[0],
    // Le sigle est écrit devant le détail (« MS 2026-001 Gagné hier. ») : la phrase ne le répète pas et commence par le mot
    // qui distingue la ligne (signé en ligne ou noté gagné), seul à tenir à côté d'un montant à six chiffres à 375 px.
    // « le 30 oct. » finit déjà la phrase.
    detail: `${quote.accepted_at ? "Signé" : "Gagné"} ${jourDe(at, ctx.today)}`.replace(/([^.])$/, "$1."),
    primary: { label: "Fixer le début", href: quoteHref(quote) },
    devisRef: ref,
    devisHref: quoteHref(quote),
  };
}

/** Prochaine action du suivi, à faire par le patron : passée, elle est « En retard » (jamais une fenêtre sortie). */
function nextAction(row: GestureRow, today: string): Pick<Geste, "due" | "late"> {
  return row.due_on
    ? { due: { date: row.due_on, label: "Prochaine action", kind: "action" }, late: row.due_on < today }
    : { due: null, late: false };
}

/** Devis relu par le client ces 48 dernières heures, sans réponse : le bon moment pour l'appeler. */
export function reluGeste(row: GestureRow, quote: PlanQuote, ctx: Context): Geste {
  const client = clientLabel(quote);
  const when = relativeDateTime(row.event_at ?? new Date().toISOString(), ctx.today);
  const ref = devisRef(quote, ctx);
  return {
    ...base(`relu:devis:${quote.id}`, "relu"),
    ...nextAction(row, ctx.today),
    title: clip(quote.client_phone?.trim() ? `Rappelez ${client}` : `Relancez ${client}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.relu[0],
    detail: `Relu ${when} (${consultationLabel(quote.view_count)}).`,
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([quote.company_id], ctx),
    devisRef: ref,
    devisHref: quoteHref(quote),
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
    tone: toneOf(row.due_on, ctx.today, { retard: true }),
  };
  if (target.envoi) {
    const company = ctx.companies.get(target.envoi.company_id)?.name ?? "l'entreprise";
    return {
      ...common,
      title: clip(`Faites le point : ${clip(target.envoi.title, 60)}`, TITLE_MAX),
      shortLabel: UNIT_LABELS.suiviEnvoi[0],
      detail: `Action prévue pour ${company}.`,
      primary: { label: "Ouvrir le suivi", href: lienDeLaLettre(target.envoi, "accueil") },
    };
  }
  const quote = target.quote!;
  const ref = devisRef(quote, ctx);
  return {
    ...common,
    title: clip(`Relancez ${clientLabel(quote)}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.suiviDevis[0],
    detail: `Action prévue pour le devis ${ref}.`,
    devisRef: ref,
    devisHref: quoteHref(quote),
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
    // Le suivi d'un devis est sur sa page (l'ancien Suivi n'est plus la porte d'entrée).
    primary: { label: "Ouvrir le devis", href: quoteHref(quote) },
    secondary: null,
    tone: "verifier",
    devisRef: devisRef(quote, ctx),
    devisHref: quoteHref(quote),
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
  const ref = devisRef(quote, ctx);
  return {
    ...base(`devis_pret:devis:${quote.id}`, "devis_pret"),
    title: clip(`Envoyez le devis de ${clientLabel(quote)}`, TITLE_MAX),
    shortLabel: UNIT_LABELS.devisPret[0],
    // La raison de la bande « à vérifier » d'abord (« À chiffrer », le mot de l'éditeur de devis) : c'est elle qui reste
    // visible quand la ligne se coupe à côté du sigle et du montant.
    detail:
      missing > 0
        ? `À chiffrer : ${missing} ${plural(missing, "poste", "postes")}. Prêt, pas encore envoyé.`
        : "Prêt, pas encore envoyé.",
    amount: ht(row.amount_ht),
    sortAmount: row.amount_ht ?? 0,
    eventAt: row.event_at,
    companies: companyRefs([quote.company_id], ctx),
    primary: { label: "Ouvrir le devis", href: quoteHref(quote) },
    dismissQuoteId: quote.id,
    tone: missing > 0 ? "verifier" : "neutre",
    devisRef: ref,
    devisHref: quoteHref(quote),
  };
}

/**
 * Appel d'offres gardé au Tri dont l'offre n'est pas partie : « Préparez l'offre : … ». Avec un brouillon commencé (son
 * entreprise est celle de la ligne), « Ouvrir le brouillon ». Rouge le jour du délai, encre de demain à J-7, rien au-delà.
 */
export function offreGardeeGeste(row: GestureRow, kept: PlanKept, ctx: Context): Geste {
  const deadline = kept.project.offer_deadline;
  const started = row.company_id ? kept.drafts.find((d) => d.company_id === row.company_id) : undefined;
  const decided = relativeDateTime(kept.decided_at, ctx.today);
  const href = `/chantiers/${kept.project_id}`;
  return {
    ...base(`offre_gardee:projet:${kept.project_id}`, "offre_gardee"),
    // Titre du chantier à 60 caractères au plus (§ 6.1.2), et le tout à TITLE_MAX comme les autres choses à faire : la
    // coupe se fait une seule fois, entre deux mots.
    title: `${OFFRE_PREFIX}${displayHeading(kept.project, { max: Math.min(60, TITLE_MAX - OFFRE_PREFIX.length) })}`,
    shortLabel: UNIT_LABELS.offreGardee[0],
    detail: started ? `Gardé au tri ${decided}. Offre commencée, à compléter.` : `Gardé au tri ${decided}.`,
    due: deadline ? fenetre(deadline, "Délai d'offre") : row.due_on ? fenetre(row.due_on, "Délai d'offre") : null,
    eventAt: row.event_at,
    companies: companyRefs(kept.company_ids, ctx),
    primary: started
      ? { label: "Ouvrir l'offre", href: lienDeLaLettre({ kind: "offre", project_id: kept.project_id, company_id: started.company_id }, "accueil") }
      : { label: "Préparer l'offre", href: `${href}?depuis=accueil#offres` },
    tone: toneOf(deadline ?? row.due_on, ctx.today),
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
    tone: "verifier",
    devisRef: devisRef(quote, ctx),
    devisHref: quoteHref(quote),
  };
}

// Tous les manques possibles, dans l'ordre de la feuille (manquesFiche d'une fiche vide) : l'ordre n'est écrit qu'une fois.
const TOUS_LES_MANQUES = manquesFiche({ signatory_name: null, phone: null, email: null, base_locality: null });

/**
 * Feuille des entreprises (sorte mise_en_route) : entreprises actives auxquelles manque l'un des 4 champs de la feuille
 * (manquesFiche, la seule règle ; leur nombre est day_counts.companies_sheet_incomplete). Rouge (trous) quand des lettres
 * attendent ces champs (profile_holes), sinon sans ton.
 */
export function feuilleGeste(
  companies: PlanCompany[],
  counts: Pick<Record<DayCountKey, number>, "profile_holes" | "profile_holes_drafts">,
  ctx: Context,
): Geste | null {
  const incomplete = companies.filter((c) => c.is_active).flatMap((c) => {
    const manques = manquesFiche(c);
    return manques.length > 0 ? [{ company: c, manques }] : [];
  });
  if (incomplete.length === 0) return null;
  const one = incomplete.length === 1 ? incomplete[0].company : null;
  const manques = TOUS_LES_MANQUES.filter((m) => incomplete.some((i) => i.manques.includes(m)));
  const holes = counts.profile_holes;
  return {
    ...base("mise_en_route", "mise_en_route"),
    title: clip(one ? `Complétez la carte ${ofName(one.name)}` : `Complétez les cartes des ${incomplete.length} entreprises`, TITLE_MAX),
    shortLabel: "les cartes des entreprises à compléter",
    detail: holes > 0 ? phraseFeuille(holes, counts.profile_holes_drafts) : `Il manque ${manquesTexte(manques)} : vos lettres auraient des passages à compléter.`,
    companies: companyRefs(
      incomplete.map((i) => i.company.id),
      ctx,
    ),
    primary: {
      // La carte de l'entreprise (nouvelle interface) ; plusieurs entreprises : leur liste, chacune y mène.
      label: "Compléter la carte",
      href: one ? `/carte-entreprise/${one.id}` : "/entreprises",
    },
    tone: holes > 0 ? "trous" : "neutre",
  };
}

/** Détail de la ligne du Tri : « 39 ont fermé hier sans décision. », « 1 a fermé hier sans décision. » ; sinon rien. */
export function triDetail(tri: Pick<TriProgress, "missedYesterday">) {
  const m = tri.missedYesterday;
  return m > 0 ? `${m} ${plural(m, "a fermé", "ont fermé")} hier sans décision.` : null;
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

/** Décomptes du Tri lus par sa ligne : triageAViser (le seul calcul du compteur) et le ton du jour. */
export type TriCounts = Pick<
  Record<DayCountKey, number>,
  "triage_due" | "triage_en_liasse" | "triage_liasses" | "triage_decided_cards_today" | "triage_closing_today"
>;

/**
 * Décisions du Tri qui restent (triageAViser : liasses à viser, plus les cartes du lot de 20) : « Tri : 22 décisions, dont
 * 2 liasses » ; « Tri : 2 liasses à viser » quand il ne reste plus de carte. Rien quand tout est décidé. Rouge si un
 * chantier du jour ferme aujourd'hui, sinon encre fine.
 */
export function triGeste(tri: TriProgress, counts: TriCounts): Geste | null {
  const { total, liasses, cartes } = triageAViser(counts);
  if (total <= 0) return null;
  // Plus aucune carte : les liasses sont tout le Tri, « dont » annoncerait une partie.
  const title =
    cartes === 0
      ? `Tri : ${liasses} ${plural(liasses, "groupe à mettre de côté", "groupes à mettre de côté")}`
      : `Tri : ${total} ${plural(total, "décision", "décisions")}${liasses > 0 ? `, dont ${liasses} ${plural(liasses, "groupe à mettre de côté", "groupes à mettre de côté")}` : ""}`;
  return {
    ...base("tri", "tri"),
    title,
    shortLabel: `${total} ${plural(total, "décision de tri", "décisions de tri")}`,
    detail: triDetail(tri),
    primary: { label: "Trier les chantiers", href: "/chantiers?etape=nouveau" },
    tone: counts.triage_closing_today > 0 ? "jour" : "bientot",
    tri,
  };
}

/**
 * Message commun sans « [à compléter] » dans les textes que son canal envoie (sentTexts : courrier → lettre ; téléphone →
 * script ; sinon objet et e-mail) : même règle que day_counts.contacts_ready_clean, pour que l'échéance et l'urgence de
 * readyGeste ne se lisent que sur les messages qui peuvent partir.
 */
export function messageSansTrou(channel: string | null, content: Json | null) {
  const via = channel === "courrier" || channel === "telephone" ? channel : "app";
  return !sentTexts(via, readContactContent(content)).some((texte) => passagesACompleter(texte).length > 0);
}

/** Fenêtre la plus proche, dans les mots du lexique : « fin d'enquête demain », « délai d'offre dans 3 jours », « … le 12 nov. ». */
function fenetreWords(window: NonNullable<PlanReady["window"]>, today: string) {
  const days = daysBetween(today, window.date);
  const when = days === 0 ? "aujourd'hui" : days === 1 ? "demain" : days <= 7 ? `dans ${days} jours` : `le ${shortDate(window.date, today)}`;
  return `${window.label.charAt(0).toLowerCase()}${window.label.slice(1)} ${when}`;
}

/**
 * Messages communs prêts à partir sans trou dans les textes de leur canal (contacts_ready_clean) : e-mail, courrier, appel.
 * ready : ces mêmes messages seulement (messageSansTrou), pour la fenêtre la plus proche. Urgent quand la fenêtre la plus
 * proche ferme aujourd'hui ou demain : il passe alors juste après les questions des clients. Quand tous les messages prêts
 * attendent au courrier, le bouton mène au courrier à poster (décision 7d).
 */
export function readyGeste(
  ready: PlanReady[],
  counts: Pick<Record<DayCountKey, number>, "ready_contacts" | "letters_to_post" | "contacts_ready_clean" | "contacts_with_holes">,
  ctx: Context,
): Geste | null {
  const k = counts.contacts_ready_clean;
  if (k <= 0) return null;
  const letters = counts.letters_to_post === counts.ready_contacts;
  const nearest = ready
    .map((r) => r.window)
    .filter((w): w is NonNullable<PlanReady["window"]> => w != null && w.date >= ctx.today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0];
  const urgent = nearest != null && nearest.date <= addDays(ctx.today, 1);
  const what = letters ? `${k} ${plural(k, "lettre", "lettres")}` : `${k} ${plural(k, "message commun", "messages communs")}`;
  const action = letters ? `Postez ${what}` : `Faites partir ${what}`;
  const holed = counts.contacts_with_holes;
  // « 20 nov. » finit déjà la phrase.
  const first = nearest && `Le premier : ${fenetreWords(nearest, ctx.today)}`.replace(/([^.])$/, "$1.");
  const detail = [first, holed > 0 && `${holed} à compléter avant l'envoi.`]
    .filter(Boolean)
    .join(" ");
  return {
    ...base(urgent ? "urgent" : "prets", urgent ? "urgent" : "prets"),
    title: urgent && letters ? `${action} avant demain` : action,
    shortLabel: letters ? `${what} à poster` : `${what} à envoyer`,
    detail: detail || null,
    due: nearest ? fenetre(nearest.date, nearest.label) : null,
    primary: letters ? { label: "Ouvrir les lettres à imprimer", href: "/lettres-a-imprimer" } : { label: "Ouvrir vos lettres et offres", href: "/lettres-et-offres" },
    tone: toneOf(nearest?.date, ctx.today),
  };
}

/**
 * Relances préparées d'une lettre ou d'une offre (envois sans réponse, permis délivrés) qui attendent l'accord du patron ;
 * celles d'un devis n'y sont pas (voir PlanInput.relancesDeDevis).
 */
export function relancesGeste(count: number): Geste | null {
  if (count <= 0) return null;
  return {
    ...base("relances", "relances"),
    title: `Relisez ${count} ${plural(count, "relance", "relances")}`,
    shortLabel: `${count} ${plural(count, "relance à relire", "relances à relire")}`,
    detail: "Envois restés sans réponse et permis délivrés. Rien ne part sans votre accord.",
    primary: { label: "Relire les relances", href: "/lettres-et-offres?famille=a_relancer" },
  };
}

/**
 * Les lettres et offres à relancer : le nombre de lignes de la famille « à relancer » de « Vos lettres et offres », la liste que
 * le geste ouvre (relances préparées, dates de relance arrivées, rappels, relances par la poste). Remplace relancesGeste dès que
 * ce nombre est lu (PlanInput.aRelancer) : un seul nombre par sujet.
 */
export function aRelancerGeste(count: number): Geste | null {
  if (count <= 0) return null;
  return {
    ...base("relances", "relances"),
    title: `Relancez ${count} ${plural(count, "lettre ou offre", "lettres et offres")}`,
    shortLabel: `${count} ${plural(count, "lettre ou offre à relancer", "lettres et offres à relancer")}`,
    detail: "Relances préparées, dates de relance arrivées et rappels. Rien ne part sans votre accord.",
    primary: { label: "Voir les lettres à relancer", href: "/lettres-et-offres?famille=a_relancer" },
  };
}

/**
 * Lettres prêtes (day_counts.drafts_letters_ready, draft_readiness.letter_ready : zéro trou, Word compris). Une offre
 * n'exige pas de destinataire (le Word n'en a pas) : le détail ne le promet pas.
 */
export function brouillonsGeste(count: number): Geste | null {
  if (count <= 0) return null;
  const lettres = `${count} ${plural(count, "lettre prête", "lettres prêtes")}`;
  return {
    ...base("brouillons", "brouillons"),
    title: `Relisez ${lettres} à partir`,
    shortLabel: lettres,
    detail: "Rien à compléter.",
    primary: { label: "Relire", href: "/lettres-et-offres?famille=lettres_a_relire" },
  };
}

/** Offres dont seules les questions à l'adjudicateur sont prêtes (day_counts.drafts_questions_ready). */
export function questionsGeste(count: number): Geste | null {
  if (count <= 0) return null;
  const offres = `${count} ${plural(count, "offre", "offres")}`;
  return {
    ...base("questions", "questions"),
    title: `Envoyez les questions de ${offres}`,
    shortLabel: `${offres} aux questions prêtes`,
    detail: "Les questions ont leur propre délai sur simap.",
    primary: { label: "Voir les questions", href: "/lettres-et-offres?famille=offres_a_preparer" },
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
    // Un document expiré est sorti du dossier (jaune biffé) ; un document qui expire bientôt, l'encre fine.
    tone: documents.some((d) => d.expired) ? "sorti" : "bientot",
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Affichage : bande de « Ensuite », nature de « Maintenant »

const BANDES: Record<Geste["tone"], BandeTon> = {
  jour: "plein",
  trous: "plein",
  bientot: "fin",
  verifier: "verifier",
  gagne: "gagne",
  sorti: "sorti",
  neutre: "aucune",
};

/** Bande de la ligne : rouge plein (aujourd'hui, trous), encre fine (de 1 à 7 jours), tireté, vert, jaune biffé, ou rien. */
export function tonBande(tone: Geste["tone"]): BandeTon {
  return BANDES[tone];
}

const NATURES: Record<GesteKind, string> = {
  client: "Question d'un client",
  urgent: "Messages à faire partir",
  signe: "Chantier signé",
  relu: "Devis relu",
  // La page qu'ouvre « Compléter la carte » : la carte demande des renseignements, pas des pièces (sorte documents).
  mise_en_route: "Carte des entreprises",
  tri: "Tri du jour",
  prets: "Messages à faire partir",
  offre_gardee: "Offre à préparer",
  suivi: "Relance prévue",
  relances: "Relances",
  brouillons: "Lettres prêtes",
  questions: "Questions prêtes",
  devis_pret: "Devis prêt",
  sans_suite: "Devis sans suite",
  part_non_envoyee: "Devis groupé",
  documents: "Documents",
};

/** Nature de la chose à faire, à côté de « Maintenant » : « Question d'un client », « Tri du jour »… */
export function natureDe(geste: Pick<Geste, "kind" | "shortLabel">): string {
  if (geste.kind === "client" && geste.shortLabel === UNIT_LABELS.version[0]) return "Demande de nouvelle version";
  return NATURES[geste.kind];
}

// ---------------------------------------------------------------------------------------------------------------------
// Assemblage

export type PlanInput = {
  today: string;
  counts: Record<DayCountKey, number>;
  rows: GestureRow[];
  companies: PlanCompany[];
  /** Lettres du sceau de chaque entreprise (companyMarksFrom), pour le sigle des devis. */
  letters: ReadonlyMap<string, string>;
  quotes: PlanQuote[];
  envois: PlanEnvoi[];
  /** Offres gardées au Tri (lignes « offre_gardee »). */
  kept?: PlanKept[];
  messages: PlanMessage[];
  ready: PlanReady[];
  documents: PlanDocument[];
  tri: TriProgress;
  /** Entreprise du choix de l'appareil (null : toutes) ; les décomptes et les lignes sont déjà ceux de sa portée. */
  entreprise: string | null;
  /**
   * Relances de devis « à valider » de la même portée (comprises dans counts.followups_to_validate) : elles se disent avec le
   * suivi de leur devis (Chantiers › Devis › À relancer), pas dans « Relisez N relances » (lettres et offres). Absent : 0.
   */
  relancesDeDevis?: number;
  /**
   * Les lignes de la famille « à relancer » de « Vos lettres et offres », de la même portée (la lecture de la base, migration
   * 20261117520000, pas encore posée). Donné (même 0), le geste des relances dit ce nombre (aRelancerGeste) à la place des
   * relances préparées. Absent ou null : les relances préparées (relancesGeste), comme aujourd'hui.
   */
  aRelancer?: number | null;
};

/** Toutes les choses à faire du jour, classées (la première est « Maintenant »). */
export function buildGestures(input: PlanInput): Geste[] {
  const ctx: Context = { today: input.today, companies: new Map(input.companies.map((c) => [c.id, c])), letters: input.letters };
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
    // Avec une entreprise, la carte ne regarde qu'elle (« Complétez la carte de MS Charpente et Couverture »).
    feuilleGeste(input.entreprise ? input.companies.filter((c) => c.id === input.entreprise) : input.companies, input.counts, ctx),
    triGeste(input.tri, input.counts),
    typeof input.aRelancer === "number"
      ? aRelancerGeste(input.aRelancer)
      : relancesGeste(Math.max(0, input.counts.followups_to_validate - (input.relancesDeDevis ?? 0))),
    brouillonsGeste(input.counts.drafts_letters_ready),
    questionsGeste(input.counts.drafts_questions_ready),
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
