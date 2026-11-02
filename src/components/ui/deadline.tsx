import { CalendarClock, Clock } from "lucide-react";
import { zurichDate, zurichTime } from "@/agenda/time";
import { daysBetween } from "@/documents/status";
import { clockLabel, shortDate, todayZurich } from "@/lib/format";
import { cn } from "./cn";

const fullDate = new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });
const fullDateTime = new Intl.DateTimeFormat("fr-CH", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Zurich",
});

/** Date complète lue et en info-bulle : « samedi 1er novembre 2026 », « … à 11 h 30 » (le premier du mois et l'heure comme on les dit). */
function fullText(value: Date, hasTime: boolean) {
  return (hasTime ? fullDateTime : fullDate)
    .format(value)
    .replace(/(^|\s)1(?= \D)/, "$11er")
    .replace(/\d{1,2}:\d{2}$/, (time) => clockLabel(time))
    .replace(/ à (?=\d)/, " à\u00a0");
}

/**
 * Échéance, du plus urgent au plus lointain : « Dépassé » en rouge ; « Aujourd'hui » en jaune plein (jaune plein = aujourd'hui) ;
 * « Demain » (avec l'heure si connue) et « J-2 » à « J-7 » en jaune doux ; plus loin, la date courte (« 1er nov. »).
 * date : jour AAAA-MM-JJ ou instant ISO. label : préfixe facultatif (« Délai d'offre »).
 * showDate : affiche aussi la date et l'heure exactes à côté de la puce (« J-3 12 nov. à 12 h »), pour les listes.
 */
export function Deadline({
  date,
  label,
  today = todayZurich(),
  showDate = false,
  className,
}: {
  date: string | null | undefined;
  label?: string;
  today?: string;
  showDate?: boolean;
  className?: string;
}) {
  if (!date) return null;
  const hasTime = date.length > 10;
  const day = hasTime ? zurichDate(date) : date;
  const value = hasTime ? new Date(date) : new Date(`${date}T12:00:00Z`);
  const days = daysBetween(today, day);
  const full = fullText(value, hasTime);
  const title = `${label ? `${label} : ` : ""}${full}`;
  // Heure seulement quand elle compte (aujourd'hui, demain) et qu'elle n'est pas un minuit par défaut.
  const time = hasTime && days >= 0 && days <= 1 ? zurichTime(date) : null;
  const at = time && time !== "00:00" ? ` ${clockLabel(time)}` : "";
  const short = shortDate(day, today);
  // Heure exacte (« 12 h », « 11 h 30 »), sauf minuit par défaut.
  const clock = hasTime ? zurichTime(date) : null;
  const hour = clock && clock !== "00:00" ? clockLabel(clock) : null;
  const exact = `${short}${hour ? ` à\u00a0${hour}` : ""}`;

  let chip: React.ReactNode;
  if (days < 0) chip = <span className="rounded-full bg-danger-soft px-2 py-0.5 font-semibold text-danger">Dépassé</span>;
  else if (days <= 1)
    chip = (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold",
          days === 0 ? "bg-signal text-on-signal" : "bg-signal-soft text-on-signal dark:text-signal",
        )}
      >
        <Clock className="size-3.5" aria-hidden />
        {days === 0 ? "Aujourd'hui" : "Demain"}
        {at}
      </span>
    );
  else if (days <= 7) chip = <span className="rounded-full bg-signal-soft px-2 py-0.5 font-semibold text-on-signal dark:text-signal">J-{days}</span>;
  else
    chip = (
      <span className="inline-flex items-center gap-1.5 text-fg-2">
        <CalendarClock className="size-[15px] text-faint" aria-hidden />
        {showDate ? exact : short}
      </span>
    );
  // Puces « Dépassé » et « J-n » : la date exacte à côté ; « Aujourd'hui » et « Demain » portent déjà l'heure.
  const after = showDate && (days < 0 || (days >= 2 && days <= 7)) ? exact : null;

  return (
    <span title={title} className={cn("inline-flex shrink-0 items-center gap-1.5 text-small whitespace-nowrap tabular-nums", className)}>
      {label && <span className="text-muted">{label}</span>}
      {chip}
      {after && <span className="text-fg-2">{after}</span>}
      <span className="sr-only">({full})</span>
    </span>
  );
}
