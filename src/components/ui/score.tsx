import { cn } from "./cn";

export const SCORE_LABELS: Record<number, string> = { 3: "Très pertinent", 2: "Pertinent", 1: "Possible" };

// Colonnes de 6, 10 et 14 px : lisibles au premier coup d'œil, même dans la nuit. Rangée : 3 barres de 8 × 6 px.
const HEIGHTS = ["h-1.5", "h-2.5", "h-3.5"];

// Pleines et vides selon le fond : sur la surface, l'accent et le filet (line-strong deviendrait l'encre en Soleil, la barre
// vide y serait plus sombre que la pleine) ; sur la plaque d'encre d'un interrupteur coché, l'encre inverse et son voile.
const FILLS = {
  surface: { full: "bg-accent", empty: "bg-line" },
  encre: { full: "bg-on-ink", empty: "bg-on-ink/30" },
} as const;

// Le score donne son poids à la ligne : « Très pertinent » appuyé, « Possible » effacé.
const LABEL_TONES: Record<number, string> = { 3: "font-semibold text-fg", 2: "font-medium text-fg-2", 1: "font-medium text-muted" };

/** Trois barres remplies selon le score (3, 2 ou 1) : colonnes (défaut) ou rangée (interrupteurs du Tri), sur la surface ou sur l'encre. */
export function ScoreBars({
  score,
  sur = "surface",
  forme = "colonnes",
  className,
}: {
  score: number;
  /** encre : sur la plaque d'un interrupteur coché (bg-ink) ; défaut : sur surface. */
  sur?: "surface" | "encre";
  /** colonnes (défaut) : 3 barres verticales de 6, 10 et 14 px ; rangee : 3 barres horizontales de 8 × 6 px (interrupteurs du Tri). */
  forme?: "colonnes" | "rangee";
  className?: string;
}) {
  const fill = FILLS[sur];
  const rangee = forme === "rangee";
  return (
    <span className={cn("inline-flex shrink-0 gap-[3px]", rangee ? "items-center" : "h-3.5 items-end", className)} aria-hidden>
      {[1, 2, 3].map((level) => (
        <span key={level} className={cn(rangee ? "h-1.5 w-2 rounded-[1.5px]" : cn("w-1 rounded-[1.5px]", HEIGHTS[level - 1]), level <= score ? fill.full : fill.empty)} />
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
