import { cn } from "./cn";

export type BadgeTone = "neutral" | "accent" | "signal" | "success" | "warning" | "danger";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-2 text-fg-2 ring-1 ring-inset ring-line",
  accent: "bg-accent-soft text-accent",
  signal: "bg-signal text-on-signal",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

const DOTS: Record<BadgeTone, string> = {
  neutral: "bg-faint",
  accent: "bg-accent",
  signal: "bg-on-signal",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

/** Classes d'une pastille, pour un élément existant (ex. un lien). */
export function badgeClass(tone: BadgeTone = "neutral", className?: string) {
  return cn("inline-flex h-6 max-w-full items-center gap-1.5 rounded-full px-2.5 text-micro font-medium whitespace-nowrap tabular-nums", TONES[tone], className);
}

/** Pastille d'état : neutral, accent, signal (nouveau / à traiter), success, warning, danger ; dot ajoute un point. */
export function Badge({ tone = "neutral", dot = false, className, children, ...props }: React.ComponentProps<"span"> & { tone?: BadgeTone; dot?: boolean }) {
  return (
    <span className={badgeClass(tone, className)} {...props}>
      {dot && <span className={cn("size-1.5 shrink-0 rounded-full", DOTS[tone])} aria-hidden />}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Compteur rond en jaune chantier (éléments à traiter) ; rien si la valeur est 0. */
export function CountBadge({ value, className, label }: { value: number; className?: string; label?: string }) {
  if (!value) return null;
  return (
    <span
      className={cn(
        "inline-grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1.5 text-micro font-semibold leading-none text-on-signal tabular-nums",
        className,
      )}
    >
      {value > 99 ? "99+" : value}
      {label && <span className="sr-only"> {label}</span>}
    </span>
  );
}
