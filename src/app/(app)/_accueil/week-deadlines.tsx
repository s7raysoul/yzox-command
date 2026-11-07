import type { SupabaseClient } from "@supabase/supabase-js";
import { CalendarClock, ChevronDown, FileClock, FileWarning, HardHat, type LucideIcon, MessageSquareText, Signpost } from "lucide-react";
import Link from "next/link";
import { echeancesSemaine } from "@/agenda/ailleurs";
import { buildAgendaEvents, EVENT_TYPES, type AgendaCompany, type AgendaEvent, type AgendaEventType } from "@/agenda/events";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { EmptyState } from "@/components/ui/empty-state";
import { MetaItem } from "@/components/ui/meta";
import { Panel, listClass, panelLinkClass } from "@/components/ui/panel";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { withOrigin } from "@/lib/origins";
import { sentenceCase } from "@/lib/sentence-case";
import { ailleursEcheances } from "@/today/rules";
import type { CompanyMarks } from "./geste-row";

const EVENTS_SHOWN = 5;
const WEEK_DAYS = 7;

// Un type d'échéance ajouté plus tard prend l'icône par défaut, sans casser l'accueil.
const EVENT_ICONS: Partial<Record<AgendaEventType, LucideIcon>> = {
  delai_offre: FileClock,
  date_cle: CalendarClock,
  fin_enquete: Signpost,
  action: MessageSquareText,
  document: FileWarning,
  chantier: HardHat,
};

// Types dont le titre commence par leur nom (« Fin d'enquête — … »), déjà dit par l'icône et la date.
const PREFIXED = new Set<AgendaEventType>(["delai_offre", "fin_enquete", "chantier"]);

// Libellé du passé d'une fenêtre (lexique du cahier v3.4, § 1.4).
const PASSE: Partial<Record<AgendaEventType, string>> = { delai_offre: "Délai d'offre passé", fin_enquete: "Enquête close" };

/** Titre sans le nom du type ; un titre en capitales (avis simap) passe en casse de phrase, la commune gardée telle quelle. */
function eventTitle(event: AgendaEvent, place: string | undefined) {
  if (!PREFIXED.has(event.type)) return event.title;
  const index = event.title.indexOf(" — ");
  const title = index >= 0 ? event.title.slice(index + 3) : event.title;
  const commune = place?.replace(/(^|, )[A-Z]{2}$/, "").trim();
  return sentenceCase(title, { keep: commune ? [commune] : [] });
}

/**
 * Informations utiles d'une échéance. Délais d'offre et fins d'enquête : entreprises et commune, lues dans le détail
 * (« Entreprises · Commune, VD ») ; début des travaux : son nom et l'entreprise ; autres types : leur nom (« Date clé »…).
 */
function eventMeta(event: AgendaEvent): { place?: string; companies?: { text: string; title: string }; label?: string } {
  if (event.type === "chantier") {
    return { label: EVENT_TYPES.chantier.label, companies: event.detail ? { text: event.detail, title: event.detail } : undefined };
  }
  if (event.type !== "delai_offre" && event.type !== "fin_enquete") {
    return { label: event.type === "document" ? (event.detail ?? EVENT_TYPES.document.label) : EVENT_TYPES[event.type].label };
  }
  const parts = (event.detail ?? "").split(" · ").filter(Boolean);
  // La commune finit par le canton (« Lausanne, VD ») ou n'est que le canton.
  const placeIndex = parts.findIndex((part) => /(^|, )[A-Z]{2}$/.test(part));
  const place = placeIndex >= 0 ? parts[placeIndex] : undefined;
  const names = parts.filter((_, index) => index !== placeIndex).flatMap((part) => part.split(", "));
  return {
    place,
    companies: names.length > 0 ? { text: names.length === 1 ? names[0] : `${names.length} entreprises`, title: names.join(", ") } : undefined,
    label: names.length === 0 && !place ? EVENT_TYPES[event.type].label : undefined,
  };
}

function EventRow({ event, today, marks }: { event: AgendaEvent; today: string; marks: CompanyMarks }) {
  const Icon = EVENT_ICONS[event.type] ?? CalendarClock;
  const meta = eventMeta(event);
  // Sceaux des entreprises concernées (la plus pertinente d'abord), tirés du plan du jour : aucune lecture de plus.
  const seals = (event.companyIds ?? []).flatMap((id) => {
    const mark = marks.get(id);
    return mark ? [{ letters: mark.letters, material: mark.material }] : [];
  });
  return (
    <li>
      <Link href={withOrigin(event.href, "accueil")} className="flex min-w-0 items-start gap-3 px-5 py-3.5 transition-colors hover:bg-surface-2 lg:px-6">
        <Icon className="mt-0.5 text-muted" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] font-medium text-fg">
            <span className="sr-only">{EVENT_TYPES[event.type].label} : </span>
            {eventTitle(event, meta.place)}
          </span>
          <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small text-muted">
            <Deadline
              date={event.start ?? event.date}
              kind={event.type === "action" ? "action" : "fenetre"}
              passe={PASSE[event.type]}
              today={today}
            />
            <MetaItem kind="place">{meta.place}</MetaItem>
            {meta.companies && (
              <MetaItem kind="company" marks={seals} title={meta.companies.title}>
                {meta.companies.text}
              </MetaItem>
            )}
            {meta.label && <span className="min-w-0 truncate">{meta.label}</span>}
            {/* Contour d'encre : une visite obligatoire n'est ni un jour ni une erreur (décision 3). */}
            {event.mandatory && (
              <span className="inline-flex h-6 items-center rounded-full px-2.5 text-micro font-semibold text-fg ring-1 ring-inset ring-ink">Obligatoire</span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

const agendaLink = (
  <Link href="/agenda" className={panelLinkClass}>
    Voir l&apos;Agenda
  </Link>
);

/**
 * Échéances des 7 prochains jours (null si la lecture échoue). La page la lance avant le plan du jour, pour que les deux
 * lectures se fassent en même temps au lieu de se suivre ; companies : les entreprises lues par le plan du jour (une seule
 * lecture de la table par accueil).
 */
export function loadWeekEvents(
  supabase: SupabaseClient<Database>,
  today: string,
  companies: Promise<readonly AgendaCompany[]>,
): Promise<AgendaEvent[] | null> {
  return buildAgendaEvents(supabase, { from: today, to: addDays(today, WEEK_DAYS) }, { companies }).catch((error: unknown) => {
    console.error("Accueil : échéances de la semaine", error);
    return null;
  });
}

/**
 * « Cette semaine » : les 5 prochaines échéances des 7 jours (agenda), sans les délais d'offre d'un autre métier (dits en une
 * ligne à la fin, comme les « Autres lots » de l'Agenda). Ordinateur : un panneau ; téléphone : replié sous
 * « Cette semaine (k) », pour que les choses à faire restent devant. entreprise : le choix de l'appareil ; les échéances lues
 * pour toutes les entreprises sont filtrées ici (echeancesSemaine, le lot jugé pour elle seule, comme l'Agenda), et celles
 * d'ailleurs sont comptées dans une dernière ligne, « aujourd'hui » à part, sous le résumé au téléphone s'il y en a :
 * rien n'est caché.
 */
export async function WeekDeadlines({
  events: pending,
  today,
  marks,
  entreprise,
}: {
  events: Promise<AgendaEvent[] | null>;
  today: string;
  marks: CompanyMarks;
  entreprise: { id: string; cfcCodes: readonly string[] } | null;
}) {
  const read = await pending;
  // Règle commune à l'Agenda (src/agenda/ailleurs.ts) : « Ailleurs » compte les lignes de « Toutes » qui ne sont pas des
  // lignes ici, dont un délai gardé pour l'entreprise mais d'un autre métier pour elle, alors retiré de « others ».
  const semaine = read && echeancesSemaine(read, entreprise);
  const events = semaine?.lignes ?? null;
  const others = semaine?.autreMetier ?? 0;
  const shown = events?.slice(0, EVENTS_SHOWN) ?? [];
  const more = (events?.length ?? 0) - shown.length;
  const ailleurs = semaine?.ailleurs ?? [];
  const ailleursLigne = ailleursEcheances(
    ailleurs.length,
    ailleurs.filter((event) => event.date === today).length,
    "semaine",
  );
  // Au téléphone, une échéance du jour d'ailleurs ne reste pas dans le volet fermé : sa ligne passe sous le résumé.
  const ailleursHorsVolet = ailleursLigne?.rouge != null;

  const ailleursParagraphe = (className: string) =>
    ailleursLigne && (
      <p className={cn("border-t border-line px-5 text-small text-muted lg:px-6", className)}>
        {ailleursLigne.avant}
        {/* Une échéance du jour reste rouge et dite en mot, même ailleurs (règle du cadre, pas du filtre). */}
        {ailleursLigne.rouge && <span className="font-medium text-danger">{ailleursLigne.rouge}</span>}
        {ailleursLigne.apres}
      </p>
    );

  // telephone : le corps du volet, sans la ligne d'ailleurs quand elle passe sous le résumé.
  const body = (telephone: boolean) =>
    events === null ? (
      <p className="px-5 pb-3 text-small text-danger lg:px-6">Les échéances n&apos;ont pas pu être lues. Rechargez la page.</p>
    ) : (
      <>
        {shown.length === 0 ? (
          // Avec des délais d'un autre métier, la phrase qui suit les compte : l'état vide ne dit pas « rien de prévu ».
          others > 0 ? (
            <EmptyState icon={<CalendarClock aria-hidden />} title="Aucune échéance de votre métier" />
          ) : (
            <EmptyState icon={<CalendarClock aria-hidden />} title="Aucune échéance">
              Rien de prévu dans les {WEEK_DAYS} prochains jours.
            </EmptyState>
          )
        ) : (
          <ul className={listClass}>
            {shown.map((event) => (
              <EventRow key={event.uid} event={event} today={today} marks={marks} />
            ))}
          </ul>
        )}
        {more > 0 && (
          <p className="border-t border-line px-5 pt-2.5 pb-1 text-small text-muted lg:px-6">
            Et {more} {more > 1 ? "autres" : "autre"} dans l&apos;Agenda.
          </p>
        )}
        {others > 0 && (
          <p className="border-t border-line px-5 pt-2.5 pb-1 text-small text-muted lg:px-6">
            Et {others} {others > 1 ? "délais" : "délai"} d&apos;offre d&apos;un autre métier, dans{" "}
            <Link href="/agenda?depuis=accueil" className="font-medium text-accent">
              l&apos;Agenda
            </Link>
            .
          </p>
        )}
        {!(telephone && ailleursHorsVolet) && ailleursParagraphe("pt-2.5 pb-1")}
      </>
    );

  const volet = (className: string) => (
    <details className={cn("group min-w-0", className)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 [&::-webkit-details-marker]:hidden">
        <h2 className="font-display text-section text-fg">Cette semaine{events ? ` (${events.length})` : ""}</h2>
        <ChevronDown className="shrink-0 text-muted group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-line pb-2">
        {body(true)}
        <div className="px-3 pt-1">{agendaLink}</div>
      </div>
    </details>
  );

  return (
    <>
      {ailleursHorsVolet ? (
        // Le volet et la ligne d'ailleurs dans un même cadre : « aujourd'hui » se lit sans ouvrir le volet.
        <div className="min-w-0 rounded-panel border border-line bg-surface lg:hidden">
          {volet("")}
          {ailleursParagraphe("py-2.5")}
        </div>
      ) : (
        volet("rounded-panel border border-line bg-surface lg:hidden")
      )}
      <Panel title="Cette semaine" flush className="max-lg:hidden" action={agendaLink}>
        {body(false)}
      </Panel>
    </>
  );
}

/** Squelette de « Cette semaine » pendant la lecture de l'agenda : cinq lignes statiques, sans animation. */
export function WeekDeadlinesSkeleton() {
  return (
    <>
      <div className="flex min-h-14 items-center rounded-panel border border-line bg-surface px-5 lg:hidden">
        <h2 className="font-display text-section text-fg">Cette semaine</h2>
      </div>
      <Panel title="Cette semaine" flush className="max-lg:hidden">
        <ul aria-hidden className="space-y-3 px-5 pt-1 pb-3 lg:px-6">
          {Array.from({ length: EVENTS_SHOWN }, (_, index) => (
            <li key={index} className="h-11 rounded-row bg-surface-2" />
          ))}
        </ul>
      </Panel>
    </>
  );
}
