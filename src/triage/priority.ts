// Classement des cartes du tri : la fenêtre qui se ferme, la joignabilité et l'ampleur du chantier, avec les deux raisons
// les plus fortes écrites en clair (« Pourquoi en tête »). Calcul pur, sans base de données : testé par priority.test.ts.
import { daysBetween } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";

export type TriageSignals = {
  kind: "enquete" | "appel_offres";
  source: string;
  createdAt: string;
  publishedOn: string | null;
  windowEnd: string | null;
  bestScore: number;
  companiesCount: number;
  size: "petit" | "moyen" | "grand" | null;
  hasEmail: boolean;
  hasPhone: boolean;
  hasArchitectAddress: boolean;
  hasApplicantAddress: boolean;
  hasArchitectName: boolean;
  architectRelevant90d: number;
  architectReplies: number;
  architectLastSentAt: string | null;
};

export type TriagePriority = { points: number; reasons: string[]; contacted: string | null };

/** Ce que compareTriage lit d'une carte classée. */
export type Ranked = { projectId: string; points: number; windowEnd: string | null; createdAt: string };

type Candidate = Database["public"]["Views"]["triage_candidates"]["Row"];

/** Un bureau contacté depuis moins de ce nombre de jours passe après les autres (sans être écarté). */
const RECENTLY_CONTACTED_DAYS = 30;

function plural(count: number, one: string, many: string) {
  return `${count} ${count > 1 ? many : one}`;
}

/**
 * Fait de la fenêtre dans le lexique du Tri, sans l'heure (jour AAAA-MM-JJ, jour à Zurich) : « Fin d'enquête aujourd'hui »,
 * « Fin d'enquête demain », « Fin d'enquête dans 3 jours », « Fin d'enquête le 26 nov. », « Enquête close le 30 oct. » ;
 * « Délai d'offre … » pour un appel d'offres, « Délai d'offre passé le 30 oct. » après la date ; null sans date.
 * Le même texte dit le bandeau de la carte, la ligne « Suivante » et la raison « Pourquoi en tête ».
 */
export function phraseFenetre(kind: TriageSignals["kind"], day: string | null, today: string): string | null {
  if (!day) return null;
  const days = daysBetween(today, day);
  const tender = kind === "appel_offres";
  const lead = tender ? "Délai d'offre" : "Fin d'enquête";
  if (days < 0) return `${tender ? "Délai d'offre passé" : "Enquête close"} le ${shortDate(day, today)}`;
  if (days === 0) return `${lead} aujourd'hui`;
  if (days === 1) return `${lead} demain`;
  if (days <= 7) return `${lead} dans ${days} jours`;
  return `${lead} le ${shortDate(day, today)}`;
}

/** Une raison de fenêtre (le bandeau de la carte la dit déjà) : toutes commencent par l'un de ces deux mots. */
function isFenetre(reason: string) {
  return /^(Fin d'enquête|Délai d'offre) /.test(reason);
}

/** Phrase et points de la fenêtre (fin d'enquête ou délai de l'appel d'offres), par rapport au jour à Zurich. */
function windowContribution(s: TriageSignals, today: string): [number, string] | null {
  if (!s.windowEnd) return null;
  const days = daysBetween(today, s.windowEnd);
  if (days < 0 || days > 14) return null;
  const phrase = phraseFenetre(s.kind, s.windowEnd, today)!;
  if (days <= 1) return [30, phrase];
  if (days <= 7) return [days <= 3 ? 30 : 20, phrase];
  return [10, phrase];
}

/** Repéré depuis moins de 72 heures : les chantiers frais d'abord. */
function freshContribution(s: TriageSignals, now: Date): [number, string] | null {
  const hours = (now.getTime() - Date.parse(s.createdAt)) / 3_600_000;
  if (!(hours >= 0) || hours >= 72) return null;
  if (hours < 1) return [15, "Repéré il y a moins d'une heure"];
  if (hours < 24) return [15, `Repéré il y a ${Math.floor(hours)} h`];
  return [8, `Repéré il y a ${plural(Math.floor(hours / 24), "jour", "jours")}`];
}

/** Le meilleur moyen de joindre quelqu'un, dans l'ordre de resolveRecipient ; un appel d'offres se joint par la plateforme. */
function reachContribution(s: TriageSignals): [number, string] | null {
  if (s.kind === "appel_offres") return [25, "Appel d'offres public"];
  if (s.hasEmail) return [25, "Architecte joignable par e-mail"];
  if (s.hasPhone) return [20, "Architecte joignable par téléphone"];
  if (s.hasArchitectAddress) return [18, "Architecte joignable par courrier"];
  if (s.hasApplicantAddress) return [12, "Maître d'ouvrage joignable par courrier"];
  if (s.hasArchitectName) return [8, "Architecte connu, coordonnées à trouver"];
  return null;
}

/** Points d'une carte, ses deux raisons les plus fortes et, si le bureau a été contacté récemment, la date du contact. */
export function triagePriority(s: TriageSignals, now: Date): TriagePriority {
  const today = todayZurich(now);
  const windowOpen = s.windowEnd !== null && daysBetween(today, s.windowEnd) >= 0;
  // Dans l'ordre du tableau du cahier des charges : à points égaux, la première raison l'emporte.
  const contributions: [number, string][] = [];
  const add = (entry: [number, string] | null) => {
    if (entry) contributions.push(entry);
  };
  add(windowContribution(s, today));
  add(freshContribution(s, now));
  add(reachContribution(s));
  if (s.companiesCount > 1) add([Math.min(6 * (s.companiesCount - 1), 24), `${s.companiesCount} de vos entreprises`]);
  if (s.size === "grand") add([15, "Grand chantier"]);
  else if (s.size === "moyen") add([8, "Chantier moyen"]);
  if (s.bestScore === 3) add([10, "Très pertinent"]);
  if (s.source === "ne_sitn" && s.kind === "enquete" && windowOpen) add([10, "Plan publié : devis possible"]);
  if (s.architectReplies > 0) add([10, "Ce bureau vous a déjà répondu"]);
  if (s.architectRelevant90d >= 3) add([5, `Bureau actif : ${s.architectRelevant90d} projets en 90 jours`]);

  let points = contributions.reduce((sum, [p]) => sum + p, 0);
  // Tri stable : l'ordre du tableau départage les égalités.
  const reasons = [...contributions].sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, phrase]) => phrase);

  let contacted: string | null = null;
  if (s.architectLastSentAt) {
    const sentDay = todayZurich(new Date(s.architectLastSentAt));
    const days = daysBetween(sentDay, today);
    if (days >= 0 && days < RECENTLY_CONTACTED_DAYS) {
      points -= 10;
      contacted = `Bureau contacté le ${shortDate(sentDay, today)}`;
    }
  }
  return { points, reasons, contacted };
}

/**
 * Raisons du classement en une phrase : « Fin d'enquête demain, architecte joignable par courrier ». sansFenetre (carte du
 * Tri) : sans la raison de fenêtre, que le bandeau dit déjà ; chaîne vide s'il ne reste aucune raison.
 */
export function whyText(reasons: readonly string[], { sansFenetre = false }: { sansFenetre?: boolean } = {}) {
  return reasons
    .filter((reason) => !(sansFenetre && isFenetre(reason)))
    .map((reason, index) => (index === 0 ? reason : reason.charAt(0).toLowerCase() + reason.slice(1)))
    .join(", ");
}

/** Points décroissants, puis la fenêtre la plus proche (sans fin connue en dernier), le plus récent, puis l'identifiant. */
export function compareTriage(a: Ranked, b: Ranked): number {
  if (a.points !== b.points) return b.points - a.points;
  if (a.windowEnd !== b.windowEnd) {
    if (a.windowEnd === null) return 1;
    if (b.windowEnd === null) return -1;
    return a.windowEnd < b.windowEnd ? -1 : 1;
  }
  const created = Date.parse(b.createdAt) - Date.parse(a.createdAt);
  if (created) return created;
  return a.projectId < b.projectId ? -1 : a.projectId > b.projectId ? 1 : 0;
}

/** Signaux d'une ligne de la vue triage_candidates (les colonnes d'une vue sont toutes facultatives dans les types). */
export function triageSignals(row: Candidate): TriageSignals {
  const size = row.size === "petit" || row.size === "moyen" || row.size === "grand" ? row.size : null;
  return {
    kind: row.kind === "appel_offres" ? "appel_offres" : "enquete",
    source: row.source,
    createdAt: row.created_at,
    publishedOn: row.published_on,
    windowEnd: row.window_end,
    bestScore: row.best_score ?? 0,
    companiesCount: row.companies_count ?? 0,
    size,
    hasEmail: row.has_email === true,
    hasPhone: row.has_phone === true,
    hasArchitectAddress: row.has_architect_address === true,
    hasApplicantAddress: row.has_applicant_address === true,
    hasArchitectName: row.has_architect_name === true,
    architectRelevant90d: row.architect_relevant_90d ?? 0,
    architectReplies: row.architect_replies ?? 0,
    architectLastSentAt: row.architect_last_sent_at,
  };
}
