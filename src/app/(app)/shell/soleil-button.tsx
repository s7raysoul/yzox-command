"use client";

import { Sun } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useAffichage } from "./coque";

/**
 * Bouton Soleil de la barre du haut : le clair renforcé pour lire dehors. Allumé à l'encre. Le contraste accru de l'appareil
 * ne l'allume ni ne le bloque : il reste libre.
 */
export function SoleilButton() {
  const { soleil, basculerSoleil } = useAffichage();
  return (
    <button
      type="button"
      onClick={basculerSoleil}
      aria-pressed={soleil}
      aria-label="Soleil"
      title={"Soleil\u00a0: plus de contraste pour lire dehors"}
      className={cn(
        "grid size-(--control-h) shrink-0 place-items-center rounded-full transition-colors",
        soleil ? "bg-ink text-on-ink" : "text-fg-2 hover:bg-surface-2",
      )}
    >
      <Sun className="size-5" aria-hidden />
    </button>
  );
}
