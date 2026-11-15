"use client";

import { useEffect, useState } from "react";
import { cn } from "@/components/ui/cn";

export type TriIllustrationName = "guide" | "termine" | "vide";

/**
 * Dessin au trait du tri (guide, fin de pile, file vide) posé en mask-image sur un bloc muted de 160 × 120 px : il suit le
 * mode sombre sans ajouter de couleur. Si le fichier ne se charge pas, le repli (une icône, ou rien) prend sa place.
 */
export function TriIllustration({ name, fallback = null, className }: { name: TriIllustrationName; fallback?: React.ReactNode; className?: string }) {
  const src = `/tri/${name}.svg`;
  const [failed, setFailed] = useState(false);

  // Un masque introuvable rendrait le bloc invisible sans le dire : le fichier est vérifié à part (servi depuis le cache).
  useEffect(() => {
    const probe = new Image();
    probe.onerror = () => setFailed(true);
    probe.src = src;
    return () => {
      probe.onerror = null;
    };
  }, [src]);

  if (failed) return fallback;
  const mask = `url("${src}")`;
  return (
    <span
      aria-hidden
      className={cn("block h-[120px] w-[160px] shrink-0 bg-muted", className)}
      style={{
        maskImage: mask,
        WebkitMaskImage: mask,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
      }}
    />
  );
}
