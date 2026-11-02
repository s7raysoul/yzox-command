"use client";

import { useLinkStatus } from "next/link";
import { cn } from "@/components/ui/cn";

// Retour au toucher d'un lien du menu, tant que la page demandée n'a pas répondu : l'icône pâlit et un trait de cote paraît,
// sur lequel glisse le point jaune. Toujours rendus, seule leur opacité change : rien ne bouge autour.

/** Icône d'un lien du menu, à 60 % d'opacité pendant l'attente. À placer dans un <Link>. */
export function PendingIcon({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={cn("inline-flex", pending && "opacity-60")}>{children}</span>;
}

/**
 * Trait de cote de 1 px (fg-2, le trait de la Cote) et point jaune cerclé d'encre qui glisse dessus pendant l'attente ;
 * className le place (position absolue dans le lien). Le point n'est animé que pendant l'attente, et reste au milieu avec la
 * réduction des animations. À placer dans un <Link>.
 */
export function PendingBar({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span aria-hidden className={cn("pointer-events-none absolute h-px bg-fg-2", pending ? "opacity-100" : "opacity-0", className)}>
      <span className={cn("absolute top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-signal ring-1 ring-ink", pending && "animate-point-cote")} />
    </span>
  );
}
