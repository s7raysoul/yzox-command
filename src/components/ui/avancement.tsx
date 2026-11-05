import { Check } from "lucide-react";
import { cn } from "./cn";

const CASE = "w-6 rounded-[2px]";

/**
 * Avancement d'une affaire en cases (Suivi) : franchies à l'encre, la suivante cerclée d'encre et plus haute que les autres
 * (en Soleil et au contraste accru, line-strong vaut l'encre : la forme seule la distingue ; ses marges négatives gardent la
 * hauteur de la rangée), les autres vides ; une affaire signée a toutes ses cases vertes et une coche, une affaire perdue
 * toutes ses cases biffées. Le libellé dit l'étape ; une affaire perdue se lit « Affaire perdue », sans numéro d'étape.
 */
export function Avancement({
  cases,
  franchies,
  etat,
  label,
  className,
}: {
  cases: 3 | 5;
  franchies: 0 | 1 | 2 | 3 | 4 | 5;
  etat: "en_cours" | "signe" | "perdu";
  label: string;
  className?: string;
}) {
  const caseClass = (index: number) => {
    if (etat === "signe") return "h-2 bg-success";
    if (etat === "perdu") return "h-2 biffure";
    if (index < franchies) return "h-2 bg-ink";
    if (index === franchies) return "-my-0.5 h-3 bg-surface ring-2 ring-inset ring-ink";
    return "h-2 bg-surface ring-1 ring-inset ring-line-strong";
  };
  // Une affaire perdue n'a franchi aucune case (toutes biffées) : on ne lit pas « Étape 5 sur 5 ».
  const lu = etat === "perdu" ? "Affaire perdue" : `Étape ${franchies} sur ${cases} : ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  return (
    <div role="img" aria-label={lu} className={cn("flex items-center gap-2", className)}>
      <span className="flex shrink-0 gap-[2px]">
        {Array.from({ length: cases }, (_, index) => (
          <span key={index} className={cn(CASE, caseClass(index))} />
        ))}
      </span>
      <span className="inline-flex min-w-0 items-center gap-1 text-small text-fg-2">
        {etat === "signe" && <Check className="size-3.5 text-success" aria-hidden />}
        <span className="truncate">{label}</span>
      </span>
    </div>
  );
}
