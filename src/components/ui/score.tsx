import { cn } from "./cn";

export const SCORE_LABELS: Record<number, string> = { 3: "Très pertinent", 2: "Pertinent", 1: "Possible" };

const HEIGHTS = ["h-1.5", "h-[9px]", "h-3"];

/** Trois barres verticales remplies selon le score (3, 2 ou 1), en bleu plan. */
export function ScoreBars({ score, className }: { score: number; className?: string }) {
  return (
    <span className={cn("inline-flex h-3 shrink-0 items-end gap-[2px]", className)} aria-hidden>
      {[1, 2, 3].map((level) => (
        <span key={level} className={cn("w-[3px] rounded-[1px]", HEIGHTS[level - 1], level <= score ? "bg-accent" : "bg-line-strong")} />
      ))}
    </span>
  );
}

/** Score de pertinence : barres et libellé (« Très pertinent », « Pertinent », « Possible »). */
export function ScoreBadge({ score, showLabel = true, className }: { score: number; showLabel?: boolean; className?: string }) {
  const label = SCORE_LABELS[score] ?? "Non évalué";
  return (
    <span className={cn("inline-flex items-center gap-2 text-small font-medium text-fg-2", className)} title={showLabel ? undefined : label}>
      <ScoreBars score={score} />
      {showLabel ? label : <span className="sr-only">{label}</span>}
    </span>
  );
}
