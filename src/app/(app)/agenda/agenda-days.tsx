import { CalendarCheck2, CalendarClock, FileClock, FileWarning, HardHat, type LucideIcon, MessageSquareText, Signpost, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { EVENT_TYPES, type AgendaEvent, type AgendaEventType } from "@/agenda/events";
import { zurichTime } from "@/agenda/time";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { addDays } from "@/documents/status";

const dayFormat = new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Zurich" });
const dayYearFormat = new Intl.DateTimeFormat("fr-CH", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Zurich",
});
const weekdayShort = new Intl.DateTimeFormat("fr-CH", { weekday: "short", timeZone: "Europe/Zurich" });
const monthShort = new Intl.DateTimeFormat("fr-CH", { month: "short", timeZone: "Europe/Zurich" });

// Nom de chaque type au singulier et au pluriel, pour la phrase de résumé.
const TYPE_COUNTS: Record<AgendaEventType, [string, string]> = {
  delai_offre: ["délai d'offre", "délais d'offre"],
  date_cle: ["date clé", "dates clés"],
  fin_enquete: ["fin d'enquête", "fins d'enquête"],
  action: ["action de suivi", "actions de suivi"],
  document: ["document à renouveler", "documents à renouveler"],
  chantier: ["début de travaux", "débuts de travaux"],
};

/** « 56 délais d'offre, 4 fins d'enquête et 2 actions de suivi, dont 1 obligatoire. » */
function countSentence(counts: Map<AgendaEventType, number>, mandatory: number) {
  const parts = (Object.keys(TYPE_COUNTS) as AgendaEventType[])
    .filter((type) => counts.has(type))
    .map((type) => {
      const count = counts.get(type) ?? 0;
      return `${count} ${TYPE_COUNTS[type][count > 1 ? 1 : 0]}`;
    });
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} et ${parts.at(-1)}` : (parts[0] ?? "");
  return `${list}${mandatory > 0 ? `, dont ${mandatory} ${mandatory > 1 ? "obligatoires" : "obligatoire"}` : ""}.`;
}

const TYPE_ICONS: Record<AgendaEventType, LucideIcon> = {
  delai_offre: FileClock,
  date_cle: CalendarClock,
  fin_enquete: Signpost,
  action: MessageSquareText,
  document: FileWarning,
  chantier: HardHat,
};

// Midi UTC : toujours le même jour à Zurich, été comme hiver.
function noon(date: string) {
  return new Date(`${date}T12:00:00Z`);
}

function longDay(date: string, today: string) {
  return (date.slice(0, 4) === today.slice(0, 4) ? dayFormat : dayYearFormat).format(noon(date));
}

/** « 11 h 00 » plutôt que « 11:00 », comme les échéances de l'accueil. */
function timeLabel(iso: string) {
  return zurichTime(iso).replace(":", " h ").replace(/^0/, "");
}

/** Titre sans le préfixe « Remise des offres — », « Fin d'enquête — » ou « Début des travaux — », déjà dit par la pastille du type. */
function eventTitle(event: AgendaEvent) {
  if (event.type !== "delai_offre" && event.type !== "fin_enquete" && event.type !== "chantier") return event.title;
  const index = event.title.indexOf(" — ");
  return index >= 0 ? event.title.slice(index + 3) : event.title;
}

/**
 * Détail d'une échéance. Délais d'offre et fins d'enquête : entreprises et commune, séparées dans le détail
 * (« Entreprises · Commune, VD ») ; autres types : le texte tel quel (note, « Attestation à renouveler »).
 */
function eventDetail(event: AgendaEvent): { place?: string; companies?: string; text?: string } {
  if (!event.detail) return {};
  if (event.type !== "delai_offre" && event.type !== "fin_enquete") return { text: event.detail };
  const parts = event.detail.split(" · ").filter(Boolean);
  // La commune finit par le canton (« Lausanne, VD ») ou n'est que le canton.
  const placeIndex = parts.findIndex((part) => /(^|, )[A-Z]{2}$/.test(part));
  return {
    place: placeIndex >= 0 ? parts[placeIndex] : undefined,
    companies: parts.filter((_, index) => index !== placeIndex).join(", ") || undefined,
  };
}

/** Échéances groupées par jour : une colonne de date à gauche (aujourd'hui en jaune chantier), les échéances à droite. */
export function AgendaDays({ events, today, days }: { events: AgendaEvent[]; today: string; days: number }) {
  if (events.length === 0) {
    return (
      <Panel>
        <EmptyState icon={<CalendarCheck2 aria-hidden />} title={`Aucune échéance dans les ${days} prochains jours`}>
          Les délais apparaissent ici dès qu&apos;un appel d&apos;offres pertinent, un dossier lu par l&apos;IA, une enquête avec brouillon, une action du
          suivi ou un document à renouveler tombe dans la période.
        </EmptyState>
      </Panel>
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
  // Aujourd'hui reste visible en tête, même sans échéance : il sert de repère.
  const dayList: [string, AgendaEvent[]][] = byDay.has(today) ? [...byDay] : [[today, []], ...byDay];

  return (
    <div className="space-y-4">
      <p className="text-small text-muted tabular-nums">{countSentence(counts, mandatory)}</p>

      <Panel flush>
        <ul className={cn(listClass, "-mb-2")}>
          {dayList.map(([date, items]) => {
            const isToday = date === today;
            const near = isToday ? "Aujourd'hui" : date === tomorrow ? "Demain" : null;
            const value = noon(date);
            const headingId = `jour-${date}`;
            return (
              <li key={date} className="flex min-w-0 gap-3 px-4 py-4 sm:gap-5 sm:px-5 lg:px-6">
                {/* Colonne de date : jour de la semaine, numéro (jaune plein aujourd'hui), mois. */}
                <div className="w-12 shrink-0 pt-0.5 text-center" aria-hidden>
                  <span className={cn("block text-micro font-medium", isToday ? "text-fg" : "text-muted")}>{weekdayShort.format(value)}</span>
                  <span
                    className={cn(
                      "mx-auto mt-0.5 grid size-10 place-items-center rounded-full font-display text-[19px] leading-none tabular-nums",
                      isToday ? "bg-signal text-on-signal" : "text-fg",
                    )}
                  >
                    {value.getUTCDate()}
                  </span>
                  <span className="mt-0.5 block text-micro text-muted">
                    {monthShort.format(value)}
                    {date.slice(0, 4) !== today.slice(0, 4) && <span className="block tabular-nums">{date.slice(0, 4)}</span>}
                  </span>
                </div>

                <section aria-labelledby={headingId} className="min-w-0 flex-1">
                  <h2 id={headingId} className={cn("pt-0.5 text-small font-semibold", isToday ? "text-fg" : near ? "text-fg-2" : "sr-only")}>
                    {near && <span>{near}</span>}
                    <span className="sr-only">
                      {near ? ", " : ""}
                      {longDay(date, today)}
                    </span>
                  </h2>
                  {items.length === 0 ? (
                    <p className="mt-1 text-small text-muted">Rien de prévu aujourd&apos;hui.</p>
                  ) : (
                    <ul className={cn("space-y-1", near && "mt-1")}>
                      {items.map((event) => (
                        <EventRow key={event.uid} event={event} />
                      ))}
                    </ul>
                  )}
                </section>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}

/** Pastille rouge pleine « Obligatoire » (visite, séance), plus forte que la couleur d'un type. */
function MandatoryBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-full bg-danger px-2.5 text-micro font-semibold whitespace-nowrap text-on-solid">
      <TriangleAlert className="size-3.5" aria-hidden />
      {children}
    </span>
  );
}

function EventRow({ event }: { event: AgendaEvent }) {
  const type = EVENT_TYPES[event.type];
  const Icon = TYPE_ICONS[event.type] ?? CalendarClock;
  const detail = eventDetail(event);
  return (
    <li>
      <Link
        href={event.href}
        className={cn(
          "-mx-2 flex min-w-0 items-start gap-3 rounded-row px-2 py-2.5 transition-colors hover:bg-surface-2 sm:-mx-3 sm:px-3",
          event.mandatory && "ring-1 ring-danger/40 ring-inset",
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-small font-semibold text-fg tabular-nums">{event.start ? timeLabel(event.start) : "Toute la journée"}</span>
            {/* Type en neutre avec son icône : l'urgence se dit par la couleur seulement (« Obligatoire », aujourd'hui). */}
            <Badge>
              <span className="inline-flex items-center gap-1">
                <Icon className="size-3.5" aria-hidden />
                {type.label}
              </span>
            </Badge>
            {event.mandatory && <MandatoryBadge>Obligatoire</MandatoryBadge>}
          </span>
          <span className="mt-1 line-clamp-2 font-medium break-words text-fg">{eventTitle(event)}</span>
          {(detail.place || detail.companies) && (
            <Meta className="mt-1">
              <MetaItem kind="place">{detail.place}</MetaItem>
              <MetaItem kind="company" title={detail.companies}>
                {detail.companies}
              </MetaItem>
            </Meta>
          )}
          {detail.text && (
            <span title={detail.text} className="mt-1 line-clamp-2 block text-small break-words text-muted">
              {detail.text}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
