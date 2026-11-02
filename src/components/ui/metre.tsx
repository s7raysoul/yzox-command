import type { TriDecision } from "@/today/types";
import { cn } from "./cn";

const SEGMENT_CLASSES: Record<TriDecision, string> = {
  garder: "bg-accent",
  ecarter: "bg-line-strong",
  plus_tard: "border border-dashed border-line-strong",
};

const MAX_SEGMENTS = 20;

/**
 * Mètre du Tri : une case par chantier du lot du jour (20 au plus), remplie selon la décision prise ; la suivante à décider
 * en jaune chantier (current), le reste vide. Graduations tous les 5 en grande taille.
 * cranIndex : la case qui vient d'être remplie se remplit d'un cran (120 ms, une fois, à son apparition) ; sans lui, rien ne
 * bouge (accueil).
 */
export function Metre({
  target,
  segments,
  current = true,
  size = "lg",
  cranIndex,
  className,
}: {
  target: number;
  segments: TriDecision[];
  current?: boolean;
  size?: "lg" | "sm";
  cranIndex?: number;
  className?: string;
}) {
  const count = Math.min(Math.max(0, Math.floor(target)), MAX_SEGMENTS);
  if (count === 0) return null;
  const done = Math.min(segments.length, count);
  const marks = Array.from({ length: Math.floor(count / 5) }, (_, index) => (index + 1) * 5);

  return (
    <div className={cn("min-w-0", className)}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={count}
        aria-valuenow={done}
        aria-valuetext={`${done} ${done > 1 ? "chantiers triés" : "chantier trié"} sur ${count}`}
        className="flex gap-[2px]"
      >
        {Array.from({ length: count }, (_, index) => {
          const decision = segments[index];
          return (
            <span
              // La case du cran change de clé quand elle se remplit : l'animation part à son apparition, une seule fois.
              key={decision && index === cranIndex ? `${index}-${decision}` : index}
              className={cn(
                "min-w-0 flex-1 rounded-[2px]",
                size === "lg" ? "h-3" : "h-1.5",
                decision
                  ? SEGMENT_CLASSES[decision]
                  : current && index === done
                    ? "bg-signal"
                    : "border border-line bg-surface-2",
                decision && index === cranIndex && "animate-cran",
              )}
            />
          );
        })}
      </div>
      {size === "lg" && marks.length > 0 && (
        <div className="relative mt-1 h-4" aria-hidden>
          {marks.map((mark) => (
            <span
              key={mark}
              className="absolute top-0 -translate-x-full text-micro text-muted tabular-nums"
              style={{ left: `${(mark / count) * 100}%` }}
            >
              {mark}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
