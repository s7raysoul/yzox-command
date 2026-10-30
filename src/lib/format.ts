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
