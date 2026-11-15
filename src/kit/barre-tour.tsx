import { X } from "lucide-react";
import Link from "next/link";
import { cn } from "./cn";

// Barre du tour guidé (maquette D, « Faire le tour ») : « Quitter » à gauche, « 4 sur 12 » à droite, et la progression en
// segments dessous (faits en vert, l'actuel en encre, la suite en gris).

const QUITTER =
  "flex min-h-12 items-center gap-1.5 rounded-full bg-rond pr-4 pl-3 text-courant font-bold text-encre shadow-carte hover:bg-carte-2 [&_svg]:size-5 [&_svg]:stroke-2";

export function BarreTour({
  position,
  total,
  quitter,
  className,
}: {
  /** Décision affichée, de 1 à total. */
  position: number;
  total: number;
  /** Lien ou geste de « Quitter ». */
  quitter: { href: string } | { onClick: () => void };
  className?: string;
}) {
  const n = Math.min(total, Math.max(1, position));
  return (
    <div className={cn("px-4 pt-1", className)}>
      <div className="flex items-center gap-3">
        {"href" in quitter ? (
          <Link href={quitter.href} className={QUITTER}>
            <X aria-hidden />
            Quitter
          </Link>
        ) : (
          <button type="button" onClick={quitter.onClick} className={QUITTER}>
            <X aria-hidden />
            Quitter
          </button>
        )}
        <p className="ml-auto text-courant font-bold text-encre-2">
          {n} sur {total}
        </p>
      </div>
      <div role="progressbar" aria-label="Avancement du tour" aria-valuemin={1} aria-valuemax={total} aria-valuenow={n} className="flex gap-1 pt-3.5">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} aria-hidden className={cn("h-[5px] flex-1 rounded-full", i < n - 1 ? "bg-action" : i === n - 1 ? "bg-encre" : "bg-carte-2")} />
        ))}
      </div>
    </div>
  );
}
