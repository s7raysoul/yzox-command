import { CalendarClock, Clock } from "lucide-react";
import { zurichDate, zurichTime } from "@/agenda/time";
import { daysBetween } from "@/documents/status";
import { todayZurich } from "@/lib/format";
import { cn } from "./cn";

const shortDay = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", timeZone: "Europe/Zurich" });
const shortDayYear = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Zurich" });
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

/**
 * Échéance, du plus urgent au plus lointain : « Dépassé » en rouge ; « Aujourd'hui » et « Demain » en jaune plein (avec l'heure si connue) ;
 * « J-2 » à « J-7 » en jaune doux ; plus loin, la date courte.
 * date : jour AAAA-MM-JJ ou instant ISO. label : préfixe facultatif (« Délai d'offre »).
 */
export function Deadline({ date, label, today = todayZurich(), className }: { date: string | null | undefined; label?: string; today?: string; className?: string }) {
  if (!date) return null;
  const hasTime = date.length > 10;
  const day = hasTime ? zurichDate(date) : date;
  const value = hasTime ? new Date(date) : new Date(`${date}T12:00:00Z`);
  const days = daysBetween(today, day);
  const full = (hasTime ? fullDateTime : fullDate).format(value);
  const title = `${label ? `${label} : ` : ""}${full}`;
  // Heure seulement quand elle compte (aujourd'hui, demain) et qu'elle n'est pas un minuit par défaut.
  const time = hasTime && days >= 0 && days <= 1 ? zurichTime(date) : null;
  const at = time && time !== "00:00" ? ` ${time.replace(":", " h ").replace(/^0/, "")}` : "";

  let chip: React.ReactNode;
  if (days < 0) chip = <span className="rounded-full bg-danger-soft px-2 py-0.5 font-semibold text-danger">Dépassé</span>;
  else if (days <= 1)
    chip = (
      <span className="inline-flex items-center gap-1 rounded-full bg-signal px-2 py-0.5 font-semibold text-on-signal">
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
        {(day.slice(0, 4) === today.slice(0, 4) ? shortDay : shortDayYear).format(value)}
      </span>
    );

  return (
    <span title={title} className={cn("inline-flex shrink-0 items-center gap-1.5 text-small whitespace-nowrap tabular-nums", className)}>
      {label && <span className="text-muted">{label}</span>}
      {chip}
      <span className="sr-only">({full})</span>
    </span>
  );
}
