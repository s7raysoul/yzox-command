import { Building2, CalendarClock, FileText, Mail, MapPin, User } from "lucide-react";
import { cn } from "./cn";

const ICONS = {
  place: MapPin,
  company: Building2,
  date: CalendarClock,
  reference: FileText,
  person: User,
  email: Mail,
} as const;

export type MetaKind = keyof typeof ICONS;

/** Rangée d'informations courtes avec icônes (remplace les chaînes « A · B · C »). */
export function Meta({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted", className)}>{children}</div>;
}

/**
 * Une information : place (commune), company (entreprise), date, reference (n° de dossier), person, email ;
 * ou une icône libre avec icon. Rien n'est rendu si children est vide.
 * wrap : le texte passe à la ligne au lieu d'être coupé (phrases d'état plus longues).
 */
export function MetaItem({
  kind,
  icon,
  title,
  wrap = false,
  className,
  children,
}: {
  kind?: MetaKind;
  icon?: React.ReactNode;
  title?: string;
  wrap?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  if (children == null || children === false || children === "") return null;
  const Icon = kind ? ICONS[kind] : null;
  return (
    <span
      title={title}
      className={cn("inline-flex min-w-0 gap-1.5", wrap ? "items-start" : "items-center", kind === "reference" || kind === "date" ? "tabular-nums" : "", className)}
    >
      <span className={cn("text-faint [&_.lucide]:size-[15px]", wrap && "flex h-[18px] shrink-0 items-center")}>{Icon ? <Icon aria-hidden /> : icon}</span>
      <span className={cn("min-w-0", wrap ? "break-words" : "truncate")}>{children}</span>
    </span>
  );
}
