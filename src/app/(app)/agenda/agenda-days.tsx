import {
  CalendarCheck2,
  CalendarClock,
  ChevronRight,
  FileClock,
  FileWarning,
  HardHat,
  type LucideIcon,
  MessageSquareText,
  Signpost,
} from "lucide-react";
import Link from "next/link";
import { EVENT_TYPES, type AgendaEvent, type AgendaEventType } from "@/agenda/events";
import { zurichTime } from "@/agenda/time";
import type { CompanyMark } from "@/brand/company-marks-from";
import { Badge } from "@/components/ui/badge";
import { Bande, bandeDe } from "@/components/ui/bande";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { Sceau } from "@/components/ui/sceau";
import { addDays } from "@/documents/status";
import { clockLabel } from "@/lib/format";
import { withOrigin } from "@/lib/origins";
import { displayHeading } from "@/lib/sentence-case";
import { echeance } from "@/lib/temps";
import { sigleDevis } from "@/quotes/sigle";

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

/**
 * « 55 délais d'offre (dont 16 lots d'un autre métier, repliés), 4 fins d'enquête et 2 actions de suivi, dont 1 obligatoire. »
 * Les lots d'un autre métier sont dits entre parenthèses : sans elles, « repliés » se lirait avec le type suivant.
 */
function countSentence(counts: Map<AgendaEventType, number>, mandatory: number, otherLots: number) {
  const parts = (Object.keys(TYPE_COUNTS) as AgendaEventType[])
    .filter((type) => counts.has(type))
    .map((type) => {
      const count = counts.get(type) ?? 0;
      const folded =
        type === "delai_offre" && otherLots > 0
          ? ` (dont ${otherLots} ${otherLots > 1 ? "lots d'un autre métier, repliés" : "lot d'un autre métier, replié"})`
          : "";
      return `${count} ${TYPE_COUNTS[type][count > 1 ? 1 : 0]}${folded}`;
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

/** « samedi 1er novembre » : le premier du mois comme on le dit. */
function longDay(date: string, today: string) {
  return (date.slice(0, 4) === today.slice(0, 4) ? dayFormat : dayYearFormat).format(noon(date)).replace(/(^|\s)1(?= \D)/, "$11er");
}

/** « 11 h », « 11 h 30 » plutôt que « 11:00 », comme les échéances de l'accueil (clockLabel). */
function timeLabel(iso: string) {
  return clockLabel(zurichTime(iso));
}

/**
 * Titre sans le préfixe « Délai d'offre — », « Fin d'enquête — » ou « Début des travaux — », déjà dit par l'icône ou la
 * pastille du type. Le titre d'un projet (après « — ») passe par displayHeading : un titre crié par simap est remis en casse de
 * phrase, la commune gardée ; le reste (« Action : MS Charpente — »…) ne change pas, sauf la relance d'un devis, qui dit son
 * sigle au lieu du nom de l'entreprise (« Action : MS 2026-002 — »).
 */
function eventTitle(event: AgendaEvent, commune: string | null, sigle: string | null) {
  const index = event.title.indexOf(" — ");
  if (index < 0) return event.title;
  const prefix =
    event.type === "delai_offre" || event.type === "fin_enquete" || event.type === "chantier"
      ? ""
      : sigle && event.type === "action"
        ? `Action\u00a0: ${sigle} — `
        : event.title.slice(0, index + 3);
  const rest = event.title.slice(index + 3);
  const heading = event.projectId ? displayHeading({ title: rest, description: null, nature: null, commune }) : rest;
  return `${prefix}${heading}`;
}

/** Délai d'offre d'un lot qui n'est pas le métier des entreprises concernées : replié sous « Autres lots ». */
function isOtherLot(event: AgendaEvent) {
  return event.type === "delai_offre" && event.lot != null && !event.lot.own;
}

/**
 * Détail d'une échéance. Délais d'offre et fins d'enquête : entreprises et commune, séparées dans le détail
 * (« Entreprises · Commune, VD ») ; début des travaux : l'entreprise (écrite une fois, avec son sceau) ; autres types : le
 * texte tel quel (note, « Attestation à renouveler »).
 */
function eventDetail(event: AgendaEvent): { place?: string; companies?: string; text?: string } {
  if (!event.detail) return {};
  if (event.type === "chantier") return { companies: event.detail };
  if (event.type !== "delai_offre" && event.type !== "fin_enquete") return { text: event.detail };
  const parts = event.detail.split(" · ").filter(Boolean);
  // La commune finit par le canton (« Lausanne, VD ») ou n'est que le canton.
  const placeIndex = parts.findIndex((part) => /(^|, )[A-Z]{2}$/.test(part));
  return {
    place: placeIndex >= 0 ? parts[placeIndex] : undefined,
    companies: parts.filter((_, index) => index !== placeIndex).join(", ") || undefined,
  };
}

/**
 * Échéances groupées par jour : une colonne de date à gauche (aujourd'hui en rouge), les échéances à droite, chacune avec la
 * bande de l'échelle du temps ; les délais d'offre d'un lot d'un autre métier repliés en fin de journée. marks : sceaux des
 * entreprises (getCompanyMarks).
 */
export function AgendaDays({ events, today, days, marks }: { events: AgendaEvent[]; today: string; days: number; marks: Map<string, CompanyMark> }) {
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
  const otherLots = events.filter(isOtherLot).length;
  const tomorrow = addDays(today, 1);
  // Aujourd'hui reste visible en tête, même sans échéance : il sert de repère.
  const dayList: [string, AgendaEvent[]][] = byDay.has(today) ? [...byDay] : [[today, []], ...byDay];

  return (
    <div className="space-y-4">
      <p className="text-small text-muted tabular-nums">{countSentence(counts, mandatory, otherLots)}</p>

      <Panel flush>
        <ul className={cn(listClass, "-mb-2")}>
          {dayList.map(([date, items]) => {
            const isToday = date === today;
            const near = isToday ? "Aujourd'hui" : date === tomorrow ? "Demain" : null;
            const value = noon(date);
            const headingId = `jour-${date}`;
            return (
              <li key={date} className="flex min-w-0 gap-3 px-4 py-4 sm:gap-5 sm:px-5 lg:px-6">
                {/* Colonne de date : jour de la semaine, numéro (rouge plein aujourd'hui : le jour), mois. */}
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
                    <DayEvents items={items} marks={marks} today={today} spaced={Boolean(near)} />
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

/** Échéances d'un jour, puis les lots d'un autre métier repliés sous « Autres lots ({k}) ». */
function DayEvents({ items, marks, today, spaced }: { items: AgendaEvent[]; marks: Map<string, CompanyMark>; today: string; spaced: boolean }) {
  const main = items.filter((event) => !isOtherLot(event));
  const others = items.filter(isOtherLot);
  return (
    <div className={cn(spaced && "mt-1")}>
      {main.length > 0 && (
        <ul className="space-y-1">
          {main.map((event) => (
            <EventRow key={event.uid} event={event} marks={marks} today={today} />
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <details className="group">
          <summary className="-mx-2 inline-flex min-h-(--control-h) cursor-pointer list-none items-center gap-1.5 rounded-row px-2 text-small font-medium text-fg-2 hover:text-fg sm:-mx-3 sm:px-3 pointer-fine:min-h-9 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
            Autres lots ({others.length})
          </summary>
          <ul className="space-y-1">
            {others.map((event) => (
              <EventRow key={event.uid} event={event} marks={marks} today={today} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Pastille « Obligatoire » (visite, séance) : contour d'encre, ni un jour ni une erreur. */
function MandatoryBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center rounded-full px-2.5 text-micro font-semibold whitespace-nowrap text-fg ring-1 ring-ink ring-inset">
      {children}
    </span>
  );
}

function EventRow({ event, marks, today }: { event: AgendaEvent; marks: Map<string, CompanyMark>; today: string }) {
  const type = EVENT_TYPES[event.type];
  const Icon = TYPE_ICONS[event.type] ?? CalendarClock;
  const detail = eventDetail(event);
  const commune = detail.place?.replace(/(^|, )[A-Z]{2}$/, "").trim() || null;
  const tender = event.type === "delai_offre";
  // Sceaux dans l'ordre des entreprises de l'échéance (la plus pertinente d'abord), noms écrits à côté.
  const companyMarks = (event.companyIds ?? []).flatMap((id) => marks.get(id) ?? []);
  const companies = companyMarks.length > 0 ? companyMarks.map((m) => m.name).join(", ") : detail.companies;
  // Échéance d'un devis : le sigle (« MS 2026-002 ») dit l'entreprise et le devis ; ni son nom ni son sceau à côté.
  const sigle = event.quoteNumber && companyMarks.length > 0 ? sigleDevis(companyMarks[0].letters, event.quoteNumber) : null;
  return (
    <li>
      {/* Bande au bord gauche : rouge le jour même, trait d'encre de 1 à 7 jours (échelle du temps). La page d'arrivée
          revient à l'Agenda (`?depuis=agenda`) ; le flux .ics garde des liens nus. Une attestation mène à la fiche entreprise,
          qui ne lit pas `depuis` : un lien nu, pour que la coque n'allume pas « Agenda » à côté du retour « Entreprises ». */}
      <Link
        href={event.type === "document" ? event.href : withOrigin(event.href, "agenda")}
        className={cn(
          "relative -mx-3 flex min-w-0 items-start gap-3 overflow-hidden rounded-row px-3 py-2.5 transition-colors hover:bg-surface-2",
          event.mandatory && "ring-1 ring-line-strong ring-inset",
        )}
      >
        <Bande ton={bandeDe(echeance(event.date, today))} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {tender ? (
              // Délai d'offre : une icône et l'heure, au lieu d'une pastille répétée sur chaque ligne.
              <span className="inline-flex items-center gap-1.5 text-small font-semibold text-fg tabular-nums">
                <FileClock className="size-4 text-muted" aria-hidden />
                <span className="sr-only">{type.label}, </span>
                {event.start ? timeLabel(event.start) : "Toute la journée"}
              </span>
            ) : (
              <>
                <span className="text-small font-semibold text-fg tabular-nums">{event.start ? timeLabel(event.start) : "Toute la journée"}</span>
                {/* Type en neutre avec son icône : l'urgence se dit par la bande et la case du jour, pas par le type. */}
                <Badge>
                  <span className="inline-flex items-center gap-1">
                    <Icon className="size-3.5" aria-hidden />
                    {type.label}
                  </span>
                </Badge>
              </>
            )}
            {event.mandatory && <MandatoryBadge>Obligatoire</MandatoryBadge>}
          </span>
          <span className="mt-1 line-clamp-2 font-medium break-words text-fg">{eventTitle(event, commune, sigle)}</span>
          {tender && event.lot && <LotLine lot={event.lot} marks={marks} />}
          {sigle ? (
            event.type !== "action" && (
              <Meta className="mt-1">
                <MetaItem kind="reference" title={companies}>
                  {sigle}
                </MetaItem>
              </Meta>
            )
          ) : (
            (detail.place || companies) && (
              <Meta className="mt-1">
                <MetaItem kind="place">{detail.place}</MetaItem>
                <MetaItem kind="company" marks={companyMarks} title={companies}>
                  {companies}
                </MetaItem>
              </Meta>
            )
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

/**
 * Lot CFC officiel du marché : « Lot CFC 242 : votre métier, FS Chauffage » (avec le sceau de l'entreprise dont c'est le
 * métier), ou « Lot d'un autre métier : CFC 23 Installations électriques » (premier code et son libellé). Espace insécable
 * avant « : ».
 */
function LotLine({ lot, marks }: { lot: NonNullable<AgendaEvent["lot"]>; marks: Map<string, CompanyMark> }) {
  if (lot.own) {
    const mark = lot.ownCompanyId ? marks.get(lot.ownCompanyId) : undefined;
    return (
      <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-small text-fg-2">
        <span>
          Lot CFC {lot.ownCode}
          {"\u00a0"}: votre métier{mark ? "," : ""}
        </span>
        {mark && (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Sceau letters={mark.letters} material={mark.material} size={24} />
            <span className="truncate">{mark.short}</span>
          </span>
        )}
      </span>
    );
  }
  const lead = lot.codes[0];
  return (
    <span className="mt-1 block truncate text-small text-muted">
      Lot d&apos;un autre métier{"\u00a0"}: CFC {lead.code}
      {lead.label ? ` ${lead.label}` : ""}
    </span>
  );
}
