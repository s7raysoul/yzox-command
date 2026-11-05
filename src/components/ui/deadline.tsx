import { CalendarClock, Clock } from "lucide-react";
import { zurichDate, zurichTime } from "@/agenda/time";
import { daysBetween } from "@/documents/status";
import { clockLabel, shortDate, todayZurich } from "@/lib/format";
import { echeance } from "@/lib/temps";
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
    .replace(/ à (?=\d)/, " à ");
}

// Une seule taille de pastille dans le composant, passé compris.
const PILL = "inline-flex h-6 items-center gap-1 rounded-full px-2 text-small font-semibold";

/**
 * Échéance sur l'échelle unique du temps (src/lib/temps.ts) : le rouge marque seulement aujourd'hui ; de demain à J-7, une
 * pastille au contour d'encre ; plus loin, la date courte (« 1er nov. »). Une fenêtre passée (fin d'enquête, délai d'offre,
 * échéance) sort du dossier, en jaune biffé : « Enquête close le 30 oct. » ; une prochaine action passée (kind="action", à
 * faire par le patron) est « En retard », en rouge.
 * date : jour AAAA-MM-JJ ou instant ISO. label : préfixe facultatif (« Délai d'offre »). passe : libellé du passé (« Enquête
 * close », « Délai d'offre passé » ; défaut « Fermé »). showDate : affiche aussi la date et l'heure exactes à côté de la pastille
 * (« J-3 12 nov. à 12 h »), pour les listes.
 */
export function Deadline({
  date,
  label,
  passe = "Fermé",
  today = todayZurich(),
  showDate = false,
  kind = "fenetre",
  className,
}: {
  date: string | null | undefined;
  label?: string;
  /** Libellé du passé (lexique du § 1.4) : « Enquête close », « Délai d'offre passé ». Défaut : « Fermé ». */
  passe?: string;
  today?: string;
  showDate?: boolean;
  /** fenetre (défaut) : fin d'enquête, délai d'offre, échéance d'un document ; action : prochaine action du suivi, à faire par le patron. */
  kind?: "fenetre" | "action";
  className?: string;
}) {
  if (!date) return null;
  const hasTime = date.length > 10;
  const day = hasTime ? zurichDate(date) : date;
  const value = hasTime ? new Date(date) : new Date(`${date}T12:00:00Z`);
  const when = echeance(date, today);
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
  const exact = `${short}${hour ? ` à ${hour}` : ""}`;

  // Fenêtre passée : le libellé est dans la pastille sortie, rien devant.
  const sortie = when === "passe" && kind === "fenetre";
  let chip: React.ReactNode;
  let after: string | null = null;
  if (sortie)
    chip = (
      <span className={cn(PILL, "bg-sorti text-on-sorti ring-1 ring-inset ring-on-sorti")}>
        <span className="size-2.5 shrink-0 rounded-[2px] biffure" aria-hidden />
        {passe} le {short}
      </span>
    );
  else if (when === "passe") {
    chip = <span className={cn(PILL, "bg-signal text-on-signal")}>En retard</span>;
    if (showDate) after = `prévue le ${short}`;
  } else if (when === "jour")
    chip = (
      <span className={cn(PILL, "bg-signal text-on-signal")}>
        <Clock className="size-3.5" aria-hidden />
        Aujourd&apos;hui{at}
      </span>
    );
  else if (when === "semaine") {
    chip = (
      <span className={cn(PILL, "bg-surface text-fg ring-1 ring-inset ring-ink")}>
        {days === 1 && <Clock className="size-3.5" aria-hidden />}
        {days === 1 ? `Demain${at}` : `J-${days}`}
      </span>
    );
    // « Demain » porte déjà l'heure ; « J-n » la date exacte à côté.
    if (showDate && days >= 2) after = exact;
  } else
    chip = (
      <span className="inline-flex items-center gap-1.5 text-fg-2">
        <CalendarClock className="size-[15px] text-faint" aria-hidden />
        {showDate ? exact : short}
      </span>
    );

  return (
    <span title={title} className={cn("inline-flex shrink-0 items-center gap-1.5 text-small whitespace-nowrap tabular-nums", className)}>
      {label && !sortie && <span className="text-muted">{label}</span>}
      {chip}
      {after && <span className="text-fg-2">{after}</span>}
      <span className="sr-only">({full})</span>
    </span>
  );
}
