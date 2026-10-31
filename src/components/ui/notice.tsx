import { cn } from "./cn";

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
