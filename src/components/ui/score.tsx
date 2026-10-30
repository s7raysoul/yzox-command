import { cn } from "./cn";

export const SCORE_LABELS: Record<number, string> = { 3: "Très pertinent", 2: "Pertinent", 1: "Possible" };

// Hauteurs 6, 10 et 14 px : lisibles au premier coup d'œil, même en mode sombre.
const HEIGHTS = ["h-1.5", "h-2.5", "h-3.5"];

// Le score donne son poids à la ligne : « Très pertinent » appuyé, « Possible » effacé.
const LABEL_TONES: Record<number, string> = { 3: "font-semibold text-fg", 2: "font-medium text-fg-2", 1: "font-medium text-muted" };

/** Trois barres verticales remplies selon le score (3, 2 ou 1), en bleu plan. */
export function ScoreBars({ score, className }: { score: number; className?: string }) {
  return (
    <span className={cn("inline-flex h-3.5 shrink-0 items-end gap-[3px]", className)} aria-hidden>
      {[1, 2, 3].map((level) => (
        <span key={level} className={cn("w-1 rounded-[1.5px]", HEIGHTS[level - 1], level <= score ? "bg-accent" : "bg-line-strong")} />
      ))}
    </span>
  );
}

/** Score de pertinence : barres et libellé (« Très pertinent », « Pertinent », « Possible ») ; showLabel={false} garde le libellé pour les lecteurs d'écran. */
export function ScoreBadge({ score, showLabel = true, className }: { score: number; showLabel?: boolean; className?: string }) {
  const label = SCORE_LABELS[score] ?? "Non évalué";
  return (
    <span className={cn("inline-flex items-center gap-2 text-small whitespace-nowrap", LABEL_TONES[score] ?? "text-muted", className)} title={showLabel ? undefined : label}>
      <ScoreBars score={score} />
      {showLabel ? label : <span className="sr-only">{label}</span>}
    </span>
  );
}
