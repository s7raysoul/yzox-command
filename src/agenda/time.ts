import { todayZurich } from "@/lib/format";

// Heures locales suisses ↔ instants UTC, sans bibliothèque (fuseau Europe/Zurich, heure d'été comprise).

const offsetFormat = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Zurich", timeZoneName: "longOffset" });

const timeFormat = new Intl.DateTimeFormat("fr-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });

/** Décalage de Zurich par rapport à UTC à un instant donné, en minutes (+60 en hiver, +120 en été). */
function zurichOffsetMinutes(utcMs: number) {
  const name = offsetFormat.formatToParts(new Date(utcMs)).find((p) => p.type === "timeZoneName")?.value ?? "";
  const match = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === "-" ? -minutes : minutes;
}

/**
 * Instant UTC (ISO) d'une date et d'une heure locales suisses (« 2026-11-03 », « 14:00 »).
 * Deux passes pour tomber juste autour des changements d'heure.
 */
export function zurichToUtc(date: string, time: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  let utc = asUtc - zurichOffsetMinutes(asUtc) * 60_000;
  utc = asUtc - zurichOffsetMinutes(utc) * 60_000;
  return new Date(utc).toISOString();
}

/** Jour suisse (AAAA-MM-JJ) d'un instant ISO. */
export function zurichDate(iso: string) {
  return todayZurich(new Date(iso));
}

/** Heure suisse (HH:MM) d'un instant ISO. */
export function zurichTime(iso: string) {
  return timeFormat.format(new Date(iso));
}

/** Heure lue dans une fiche de dossier (« 14:00 », « 9h30 », « 10.15 ») au format HH:MM, ou null. */
export function parseTime(value: string | null | undefined) {
  const match = /^(\d{1,2})[:h.](\d{2})$/.exec((value ?? "").trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}
