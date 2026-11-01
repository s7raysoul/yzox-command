"use client";

import { useLinkStatus } from "next/link";
import { cn } from "@/components/ui/cn";

// Retour au toucher d'un lien du menu, tant que la page demandée n'a pas répondu : l'icône pâlit et un filet bleu paraît
// sous l'élément. Toujours rendus, seule leur opacité change : rien ne bouge et rien n'est animé.

/** Icône d'un lien du menu, à 60 % d'opacité pendant l'attente. À placer dans un <Link>. */
export function PendingIcon({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={cn("inline-flex", pending && "opacity-60")}>{children}</span>;
}

/** Filet bleu de 2 px pendant l'attente ; className le place (position absolue dans le lien). À placer dans un <Link>. */
export function PendingBar({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={cn("pointer-events-none absolute h-0.5 rounded-full bg-accent", pending ? "opacity-100" : "opacity-0", className)} />;
}
