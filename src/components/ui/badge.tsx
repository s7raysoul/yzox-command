import { Check, TriangleAlert } from "lucide-react";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "accent" | "signal" | "success" | "warning" | "danger" | "sorti";

// Chaque ton a une forme en plus de sa couleur : coche du passé, cadre tireté et triangle « à vérifier », bord rouge et
// barrage de l'erreur, jaune biffé du sorti. Le rouge plein (signal) ne sert qu'aux compteurs et aux trous.
const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-2 text-fg-2 ring-1 ring-inset ring-line",
  accent: "bg-accent-soft text-accent",
  signal: "bg-signal text-on-signal",
  success: "bg-success-soft text-success",
  warning: "border border-dashed border-accent bg-warning-soft text-warning",
  danger: "bg-surface text-danger ring-1 ring-inset ring-danger",
  sorti: "bg-sorti text-on-sorti ring-1 ring-inset ring-on-sorti",
};

const DOTS: Record<BadgeTone, string> = {
  neutral: "bg-faint",
  accent: "bg-accent",
  signal: "bg-on-signal",
  success: "bg-success",
  warning: "bg-accent",
  danger: "barrage",
  sorti: "biffure",
};

// Glyphe avant le mot quand la pastille n'a pas de point : il porte le sens sans la couleur.
const GLYPHE_CARRE = "size-2.5 shrink-0 rounded-[2px]";
function glyphe(tone: BadgeTone, biffure: boolean) {
  if (tone === "success") return <Check className="size-3" aria-hidden />;
  if (tone === "warning") return <TriangleAlert className="size-3 text-accent" aria-hidden />;
  if (tone === "danger") return <span className={cn(GLYPHE_CARRE, "barrage")} aria-hidden />;
  if (tone === "sorti" || (tone === "neutral" && biffure)) return <span className={cn(GLYPHE_CARRE, "biffure")} aria-hidden />;
  return null;
}

/** Classes d'une pastille, pour un élément existant (ex. un lien) ; aucun glyphe. */
export function badgeClass(tone: BadgeTone = "neutral", className?: string) {
  return cn("inline-flex h-6 max-w-full items-center gap-1.5 rounded-full px-2.5 text-micro font-medium whitespace-nowrap tabular-nums", TONES[tone], className);
}

/**
 * Pastille d'état : neutral, accent, signal (compteurs et trous seulement), success (passé, coche), warning (« à vérifier »,
 * tireté et triangle), danger (erreur, barrage), sorti (jaune biffé) ; dot remplace le glyphe par un point ; glyphe="biffure"
 * biffe une pastille neutre (décision sortie dans une liste où le jaune crierait).
 */
export function Badge({
  tone = "neutral",
  dot = false,
  glyphe: glypheVoulu,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { tone?: BadgeTone; dot?: boolean; glyphe?: "biffure" }) {
  return (
    <span className={badgeClass(tone, className)} {...props}>
      {dot ? <span className={cn("size-1.5 shrink-0 rounded-full", DOTS[tone])} aria-hidden /> : glyphe(tone, glypheVoulu === "biffure")}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Compteur rond en rouge, chiffre blanc (éléments à traiter) ; rien si la valeur est 0. */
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
