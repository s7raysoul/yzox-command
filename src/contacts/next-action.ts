// Prochaine action posée à chaque envoi d'un message commun : le délai habituel de relance, plus long pour un courrier (le
// temps qu'il arrive), mais la veille de la fin d'enquête quand elle tombe avant : c'est le dernier moment utile.
import { addDays } from "@/documents/status";
import { FOLLOWUP_DAYS } from "@/followups/config";

export type SendVia = "app" | "messagerie" | "courrier" | "telephone";

/** Jours de plus pour un courrier, le temps qu'il arrive. */
export const MAIL_EXTRA_DAYS = 3;

/** Jour AAAA-MM-JJ de la prochaine action après un envoi, jamais avant demain. */
export function nextActionAfterSend({
  via,
  sentDay,
  windowEnd,
  today,
}: {
  via: SendVia;
  sentDay: string;
  windowEnd: string | null;
  today: string;
}): string {
  const tomorrow = addDays(today, 1);
  let day = addDays(sentDay, FOLLOWUP_DAYS + (via === "courrier" ? MAIL_EXTRA_DAYS : 0));
  if (windowEnd) {
    const eve = addDays(windowEnd, -1);
    if (eve >= tomorrow && eve <= day) day = eve;
  }
  return day < tomorrow ? tomorrow : day;
}
