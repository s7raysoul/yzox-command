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

// formatDate et formatDateTime (« 01.11.2026 ») : PDF, e-mails, Excel et notes écrites en base seulement ; jamais à l'écran
// (shortDate, longDate, longDateTime).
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

// Mois écrits à la main (et non avec Intl) : le serveur et les navigateurs n'ont pas les mêmes données de langue pour fr-CH,
// ce qui ferait différer le rendu serveur et le rendu navigateur. Lus aussi par le mur de l'année (stats/wall.ts).
export const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const MONTHS_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** Jour suisse AAAA-MM-JJ d'un jour (gardé tel quel) ou d'un instant ISO. */
function zurichDay(value: string) {
  return value.length === 10 ? value : todayZurich(new Date(value));
}

/** « 1er novembre », « 28 oct. » : le premier du mois s'écrit « 1er », comme on le dit. */
function dayMonth(day: string, short: boolean) {
  const date = Number(day.slice(8, 10));
  const month = Number(day.slice(5, 7)) - 1;
  return `${date === 1 ? "1er" : date} ${(short ? MONTHS_SHORT : MONTHS)[month]}`;
}

/**
 * Heure écrite « HH:MM » en mots : « 1 h 15 », « 11 h » (heures pleines sans minutes), avec des espaces insécables : l'heure
 * ne se coupe jamais en fin de ligne (« 19 h » puis « 01 »). La seule écriture d'une heure à l'écran.
 */
export function clockLabel(hhmm: string) {
  const [hours, minutes] = hhmm.split(":");
  return minutes === "00" ? `${Number(hours)}\u00a0h` : `${Number(hours)}\u00a0h\u00a0${minutes}`;
}

/** Heure suisse d'un instant : « 1 h 15 », « 11 h » (clockLabel). */
function hourOf(iso: string) {
  return clockLabel(zurichTimeFormat.format(new Date(iso)));
}

function dayOffset(day: string, today: string) {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Jour en mots pour un titre de groupe : « Aujourd'hui », « Hier », sinon « Mercredi 28 octobre ». */
export function relativeDay(day: string, today = todayZurich()) {
  const offset = dayOffset(day, today);
  if (offset === 0) return "Aujourd'hui";
  if (offset === -1) return "Hier";
  const text = `${WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]} ${dayMonth(day, false)}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Instant en mots, en minuscules : « aujourd'hui à 6 h 02 », « hier à 19 h », « le 1er novembre à 9 h 05 » ; « à » et
 * l'heure restent sur la même ligne (espaces insécables).
 */
export function relativeDateTime(iso: string, today = todayZurich()) {
  const date = new Date(iso);
  const day = todayZurich(date);
  const time = `à\u00a0${hourOf(iso)}`;
  const offset = dayOffset(day, today);
  if (offset === 0) return `aujourd'hui ${time}`;
  if (offset === -1) return `hier ${time}`;
  return `le ${dayMonth(day, false)}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`} ${time}`;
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

/**
 * Seule date courte à l'écran : « 1er nov. », « 28 oct. », « 1er nov. 2025 » (année seulement si ce n'est pas celle
 * d'aujourd'hui). Instant ISO (jour de Zurich) ou jour AAAA-MM-JJ.
 */
export function shortDate(value: string | null | undefined, today = todayZurich()) {
  if (!value) return null;
  const day = zurichDay(value);
  return `${dayMonth(day, true)}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`}`;
}

/** Seule date longue à l'écran : « 1er novembre 2026 », toujours avec l'année. Instant ISO (jour de Zurich) ou jour AAAA-MM-JJ. */
export function longDate(value: string | null | undefined) {
  if (!value) return null;
  const day = zurichDay(value);
  return `${dayMonth(day, false)} ${day.slice(0, 4)}`;
}

/** Instant à l'heure de Zurich : « 1er novembre 2026 à 1 h 15 », « 4 décembre 2026 à 11 h » (« à » et l'heure insécables). */
export function longDateTime(iso: string | null | undefined) {
  if (!iso) return null;
  return `${longDate(iso)} à\u00a0${hourOf(iso)}`;
}

/** Taux arrondi à l'unité : « 75 % » (espace insécable) ; « — » si le total est nul. */
export function formatRate(count: number, total: number) {
  if (!total) return "—";
  return `${Math.round((count / total) * 100)}\u00a0%`;
}
