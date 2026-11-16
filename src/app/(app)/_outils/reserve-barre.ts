"use client";

import { useEffect, useRef } from "react";

// Une barre collée en bas de l'écran (la barre « Annuler / Enregistrer » de la fiche d'une entreprise) réserve sa hauteur dans
// --barre-actions-reserve, comme la barre d'actions du kit : le message de retour se pose au-dessus d'elle, jamais dessus
// (kit/message.tsx lit --bas-reserve). Le kit et globals.css ne changent pas : la variable est posée sur la racine tant que la
// barre est là, et retirée ensuite.

/** Hauteur à réserver : la barre sans la zone de sécurité du bas, déjà réservée à part (--zone-bas). margeBasNormale : 12 px. */
export function hauteurAReserver(hauteur: number, margeBas: number, margeBasNormale = 12): number {
  return Math.ceil(hauteur - Math.max(0, margeBas - margeBasNormale));
}

export function useReserveBarre<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const barre = ref.current;
    if (!barre) return;
    const racine = document.documentElement;
    const mesurer = () => racine.style.setProperty("--barre-actions-reserve", `${hauteurAReserver(barre.offsetHeight, parseFloat(getComputedStyle(barre).paddingBottom) || 0)}px`);
    mesurer();
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(barre);
    return () => {
      observateur.disconnect();
      racine.style.removeProperty("--barre-actions-reserve");
    };
  }, []);
  return ref;
}
