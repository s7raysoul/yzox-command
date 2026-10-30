const dateFormat = new Intl.DateTimeFormat("fr-CH", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Europe/Zurich",
});

const dateTimeFormat = new Intl.DateTimeFormat("fr-CH", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Zurich",
});

export function formatDate(value: string | null | undefined) {
  return value ? dateFormat.format(new Date(value)) : null;
}

export function formatDateTime(value: string | null | undefined) {
  return value ? dateTimeFormat.format(new Date(value)) : null;
}

const isoDayFormat = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Europe/Zurich",
});

/** Date du jour en Suisse (AAAA-MM-JJ), quel que soit le fuseau du serveur. */
export function todayZurich(now = new Date()) {
  return isoDayFormat.format(now);
}

const zurichTimeFormat = new Intl.DateTimeFormat("fr-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });
const dayLongFormat = new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const dayMonthFormat = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "UTC" });
const dayMonthYearFormat = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function dayOffset(day: string, today: string) {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Jour en mots pour un titre de groupe : « Aujourd'hui », « Hier », sinon « Mercredi 28 octobre ». */
export function relativeDay(day: string, today = todayZurich()) {
  const offset = dayOffset(day, today);
  if (offset === 0) return "Aujourd'hui";
  if (offset === -1) return "Hier";
  const text = dayLongFormat.format(new Date(`${day}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Instant en mots, en minuscules : « aujourd'hui à 6 h 02 », « hier à 15 h 10 », « le 26 octobre à 15 h 10 ». */
export function relativeDateTime(iso: string, today = todayZurich()) {
  const date = new Date(iso);
  const day = todayZurich(date);
  const time = zurichTimeFormat.format(date).replace(":", " h ").replace(/^0/, "");
  const offset = dayOffset(day, today);
  if (offset === 0) return `aujourd'hui à ${time}`;
  if (offset === -1) return `hier à ${time}`;
  const value = new Date(`${day}T12:00:00Z`);
  return `le ${(day.slice(0, 4) === today.slice(0, 4) ? dayMonthFormat : dayMonthYearFormat).format(value)} à ${time}`;
}

/** Heure suisse actuelle, HH:MM. */
export function zurichNowTime(now = new Date()) {
  return zurichTimeFormat.format(now);
}

type AnalysisSummary = { summary: string | null } | { summary: string | null }[] | null | undefined;

/** Résumé de l'analyse IA d'un projet (relation un-à-un, renvoyée en objet ou en tableau selon la requête). */
export function analysisSummary(analyses: AnalysisSummary) {
  return (Array.isArray(analyses) ? analyses[0] : analyses)?.summary ?? null;
}

/**
 * Titre affiché d'un projet, le même partout : titre officiel, sinon résumé de l'analyse, sinon texte de l'avis.
 * La plupart des mises à l'enquête n'ont pas de titre : le résumé est plus lisible que le texte officiel.
 */
export function projectHeading(
  p: { title?: string | null; description?: string | null; nature?: string | null; project_analyses?: AnalysisSummary } | null | undefined,
  fallback = "Projet sans titre",
) {
  return p?.title ?? analysisSummary(p?.project_analyses) ?? p?.description ?? p?.nature ?? fallback;
}

const shortDayFormat = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", timeZone: "Europe/Zurich" });
const shortDayYearFormat = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Zurich" });

/** Date courte pour les listes : « 28 oct. », avec l'année si ce n'est pas l'année en cours (« 28 oct. 2025 »). */
export function shortDate(value: string | null | undefined, today = todayZurich()) {
  if (!value) return null;
  const date = value.length === 10 ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return (todayZurich(date).slice(0, 4) === today.slice(0, 4) ? shortDayFormat : shortDayYearFormat).format(date);
}
