import Link from "next/link";
import { EVENT_TYPES, type AgendaEvent, type AgendaEventType } from "@/agenda/events";
import { zurichTime } from "@/agenda/time";
import { addDays } from "@/documents/status";

const dayFormat = new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Zurich" });
const dayYearFormat = new Intl.DateTimeFormat("fr-CH", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Zurich",
});

function longDay(date: string, today: string) {
  // Midi UTC : toujours le même jour à Zurich, été comme hiver.
  const value = new Date(`${date}T12:00:00Z`);
  return (date.slice(0, 4) === today.slice(0, 4) ? dayFormat : dayYearFormat).format(value);
}

/** Échéances groupées par jour (« Aujourd'hui », « Demain », puis « jeudi 5 novembre »), avec le décompte par type. */
export function AgendaDays({ events, today, days }: { events: AgendaEvent[]; today: string; days: number }) {
  if (events.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center">
        <p className="font-medium text-fg-2">Aucune échéance dans les {days} prochains jours</p>
        <p className="mt-1 text-sm text-muted">
          Les délais apparaissent ici dès qu&apos;un appel d&apos;offres pertinent, un dossier lu par l&apos;IA, une enquête avec brouillon, une action du suivi ou
          un document à renouveler tombe dans la période.
        </p>
      </div>
    );
  }

  const byDay = new Map<string, AgendaEvent[]>();
  const counts = new Map<AgendaEventType, number>();
  for (const event of events) {
    byDay.set(event.date, [...(byDay.get(event.date) ?? []), event]);
    counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  }
  const mandatory = events.filter((e) => e.mandatory).length;
  const tomorrow = addDays(today, 1);

  return (
    <>
      <div className="flex flex-wrap gap-2" aria-label="Échéances par type">
        {(Object.keys(EVENT_TYPES) as AgendaEventType[])
          .filter((type) => counts.has(type))
          .map((type) => (
            <span key={type} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${EVENT_TYPES[type].className}`}>
              {EVENT_TYPES[type].label} · {counts.get(type)}
            </span>
          ))}
        {mandatory > 0 && <span className="rounded-full bg-danger px-2.5 py-0.5 text-xs font-semibold text-on-solid">Obligatoire · {mandatory}</span>}
      </div>

      <div className="space-y-6">
        {[...byDay].map(([date, items]) => {
          const near = date === today ? "Aujourd'hui" : date === tomorrow ? "Demain" : null;
          return (
            <section key={date} aria-label={longDay(date, today)} className="min-w-0 space-y-2">
              <h2 className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className={`font-semibold ${near ? "text-accent" : "text-fg first-letter:uppercase"}`}>{near ?? longDay(date, today)}</span>
                {near && <span className="text-muted">{longDay(date, today)}</span>}
              </h2>
              <ul className="space-y-2">
                {items.map((event) => (
                  <EventRow key={event.uid} event={event} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

function EventRow({ event }: { event: AgendaEvent }) {
  const type = EVENT_TYPES[event.type];
  const chip = event.mandatory ? "bg-danger-soft text-danger" : type.className;
  return (
    <li className={`flex min-w-0 gap-3 rounded-2xl border bg-surface p-3 sm:p-4 ${event.mandatory ? "border-danger/50" : "border-line"}`}>
      <p className="w-12 shrink-0 pt-0.5 text-sm font-medium tabular-nums text-fg-2">
        {event.start ? zurichTime(event.start) : <span className="text-xs font-normal text-faint">Journée</span>}
      </p>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${chip}`}>{type.label}</span>
          {event.mandatory && <span className="rounded-full bg-danger px-2 py-0.5 text-xs font-semibold text-on-solid">Obligatoire</span>}
        </div>
        <Link href={event.href} className="line-clamp-2 break-words text-sm font-medium hover:text-accent hover:underline">
          {event.title}
        </Link>
        {event.detail && (
          <p title={event.detail} className="line-clamp-2 break-words text-xs text-muted">
            {event.detail}
          </p>
        )}
      </div>
    </li>
  );
}
