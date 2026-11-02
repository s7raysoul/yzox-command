import { zurichDate, zurichTime } from "@/agenda/time";
import { daysBetween } from "@/documents/status";
import { clockLabel, shortDate } from "@/lib/format";
import { cn } from "./cn";
import { Deadline } from "./deadline";

// Jours AAAA-MM-JJ lus à midi UTC : le jour affiché ne bouge pas avec le fuseau du serveur.
const longDay = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "UTC" });
const longDayYear = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Jour suisse AAAA-MM-JJ d'un jour ou d'un instant ISO. */
function dayOf(value: string) {
  return value.length > 10 ? zurichDate(value) : value.slice(0, 10);
}

function formatDay(day: string, today: string, long: boolean) {
  if (!long) return shortDate(day, today);
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  // Phrase lue à voix haute : « le 1er octobre », pas « le 1 octobre ».
  return (sameYear ? longDay : longDayYear).format(new Date(`${day}T12:00:00Z`)).replace(/^1 /, "1er ");
}

function inDays(days: number) {
  if (days < 0) return `il y a ${-days} jour${days < -1 ? "s" : ""}`;
  if (days === 0) return "aujourd'hui";
  if (days === 1) return "demain";
  return `dans ${days} jours`;
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Ligne de cote de la fenêtre d'un chantier, comme sur un plan : de la publication (start) à la fin d'enquête ou au délai
 * d'offre (end, jour ; endTime, instant exact s'il est connu), avec un repère jaune « aujourd'hui ».
 * Sans fin connue (Genève), la ligne finit en tirets ; une fin dépassée passe la ligne en rouge.
 * startLabel : « Déposé le » pour Genève (défaut « Publié le »).
 * size="sm" : la ligne seule (11 px, repère de 8 px), en line-strong, sans les libellés dessous (la phrase lue reste) : colonne
 * vertébrale des lignes de Projets et des lettres d'À valider, où trente traits sombres domineraient la liste. L'appelant ne
 * la pose pas sans fin connue ni pour une fenêtre close.
 */
export function Cote({
  start,
  end,
  endLabel,
  today,
  endTime,
  startLabel = "Publié le",
  size = "md",
  className,
}: {
  start: string | null;
  end: string | null;
  endLabel: string;
  today: string;
  endTime?: string | null;
  startLabel?: string;
  size?: "md" | "sm";
  className?: string;
}) {
  const startDay = start ? dayOf(start) : null;
  const endDay = end ? dayOf(end) : endTime ? dayOf(endTime) : null;
  const days = endDay ? daysBetween(today, endDay) : null;
  const overdue = days != null && days < 0;

  // Place du repère entre les deux extrémités ; sans début ou sans fin, au milieu (rien à mesurer).
  let ratio = 0.5;
  if (days != null && (overdue || days === 0)) ratio = 1;
  else if (startDay && endDay) {
    const total = daysBetween(startDay, endDay);
    ratio = total > 0 ? Math.min(1, Math.max(0, daysBetween(startDay, today) / total)) : 1;
  }
  const left = `${Math.round(ratio * 1000) / 10}%`;

  // Heure exacte du délai (« 11 h », « 11 h 30 »), sauf minuit par défaut.
  const clock = endTime && endTime.length > 10 ? zurichTime(endTime) : null;
  const hour = clock && clock !== "00:00" ? clockLabel(clock) : null;

  const missingEnd = endLabel === "Fin d'enquête" ? "Fin d'enquête non publiée" : `${endLabel} : date non publiée`;
  const spoken = [
    startDay && `${startLabel} ${formatDay(startDay, today, true)}`,
    endDay && days != null
      ? `${lowerFirst(endLabel)} le ${formatDay(endDay, today, true)}${hour ? ` à ${hour}` : ""}, ${inDays(days)}`
      : lowerFirst(missingEnd),
  ]
    .filter(Boolean)
    .join(", ");

  const small = size === "sm";
  const line = overdue ? "bg-danger" : small ? "bg-line-strong" : "bg-fg-2";
  const dashed = small ? "border-line-strong" : "border-fg-2";

  return (
    <div className={cn("min-w-0", className)}>
      <div aria-hidden>
        {/* Hauteur impaire : la ligne de 1 px tombe sur un pixel entier. */}
        <div className={cn("relative mx-2", small ? "h-[11px]" : "h-[15px]")}>
          {endDay ? (
            <span className={cn("absolute inset-x-0 top-1/2 h-px -translate-y-1/2", line)} />
          ) : (
            <>
              <span className={cn("absolute left-0 top-1/2 h-px -translate-y-1/2", line)} style={{ width: left }} />
              <span className={cn("absolute right-0 top-1/2 -translate-y-1/2 border-t border-dashed", dashed)} style={{ left }} />
            </>
          )}
          {/* Traits d'extrémité obliques de la cote ; aucun à droite quand la fin n'est pas connue. */}
          <span className={cn("absolute left-0 top-1/2 h-2.5 w-px -translate-x-1/2 -translate-y-1/2 rotate-45", line)} />
          {endDay && <span className={cn("absolute right-0 top-1/2 h-2.5 w-px translate-x-1/2 -translate-y-1/2 rotate-45", line)} />}
          <span
            className={cn("absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-signal ring-2 ring-surface", small ? "size-2" : "size-2.5")}
            style={{ left }}
          />
        </div>
        {!small && (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-small max-[359px]:flex-col max-[359px]:items-start">
            {startDay && (
              <span className="text-muted tabular-nums">
                {startLabel} {formatDay(startDay, today, false)}
              </span>
            )}
            {endDay ? (
              <Deadline date={endTime ?? end} label={endLabel} today={today} className="ml-auto max-[359px]:ml-0" />
            ) : (
              <span className="ml-auto text-muted max-[359px]:ml-0">{missingEnd}</span>
            )}
          </div>
        )}
      </div>
      <span className="sr-only">{upperFirst(spoken)}.</span>
    </div>
  );
}
