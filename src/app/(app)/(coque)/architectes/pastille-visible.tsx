"use client";

import { useEffect } from "react";

/**
 * Au téléphone, la rangée des cantons défile de côté : la pastille prise (« Sans canton », « Berne ») peut être hors de
 * l'écran. Au chargement, la rangée défile jusqu'à elle, sans bouger la page de haut en bas.
 */
export function PastillePriseVisible({ rangee, cle }: { rangee: string; cle: string }) {
  useEffect(() => {
    const pastille = document.querySelector<HTMLElement>(`nav[aria-label="${rangee}"] [aria-current="page"]`);
    const nav = pastille?.closest("nav");
    if (!pastille || !nav || nav.scrollWidth <= nav.clientWidth) return;
    const p = pastille.getBoundingClientRect();
    const n = nav.getBoundingClientRect();
    nav.scrollLeft = Math.max(0, nav.scrollLeft + p.left - n.left - (n.width - p.width) / 2);
  }, [rangee, cle]);
  return null;
}
