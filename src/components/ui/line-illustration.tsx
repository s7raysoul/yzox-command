"use client";

import { useEffect, useState } from "react";
import { cn } from "./cn";

/**
 * Dessin au trait (public/plan/*.svg) posé en mask-image sur un bloc muted : il suit le mode sombre sans ajouter de couleur.
 * La taille se donne par className (160 × 120 px par défaut). Si le fichier ne se charge pas, le repli (une icône, ou rien)
 * prend sa place.
 */
export function LineIllustration({ src, fallback = null, className }: { src: string; fallback?: React.ReactNode; className?: string }) {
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
