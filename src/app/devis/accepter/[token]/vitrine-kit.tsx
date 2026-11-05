// Copie figée du kit v3.3 pour l'espace client : ne pas modifier, ne pas importer ailleurs.
// (Notice de notice.tsx, Badge de badge.tsx sans CountBadge, FormMessage de field.tsx, au commit 5ed2a56.)
import { cn } from "@/components/ui/cn";

const NOTICE_TONES = {
  neutral: "bg-surface-2 text-fg-2",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
} as const;

export type NoticeTone = keyof typeof NOTICE_TONES;

/** Information d'état dans un panneau (lecture en cours, réussite, échec, avertissement). */
export function Notice({ tone = "neutral", icon, children, className }: { tone?: NoticeTone; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-2.5 rounded-control px-3 py-2.5 text-small [&_.lucide]:mt-px [&_.lucide]:size-4", NOTICE_TONES[tone], className)}>
      {icon}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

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

/** Message d'erreur ou d'information sous un formulaire. */
export function FormMessage({ tone = "danger", children, className }: { tone?: "danger" | "success" | "warning"; children: React.ReactNode; className?: string }) {
  const tones = { danger: "bg-danger-soft text-danger", success: "bg-success-soft text-success", warning: "bg-warning-soft text-warning" };
  return (
    <p role={tone === "success" ? "status" : "alert"} className={cn("rounded-control px-3 py-2.5 text-small", tones[tone], className)}>
      {children}
    </p>
  );
}
