"use client";

import { useEffect } from "react";

/**
 * Les liens des autres écrans visent une partie d'un outil (« /entreprises/…#documents », « /parametres#collecte ») : quand cette
 * partie est un bloc replié (Repli, <details>), il s'ouvre à l'arrivée et à chaque changement d'ancre, puis la page y défile.
 * Tous les navigateurs n'ouvrent pas un <details> visé par l'ancre ; ce composant le fait pour eux. Il ne rend rien.
 */
export function OuvrirAncre() {
  useEffect(() => {
    function ouvrir() {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const cible = document.getElementById(id);
      if (!cible) return;
      let bloc: HTMLElement | null = cible;
      let ouvert = false;
      while (bloc) {
        if (bloc instanceof HTMLDetailsElement && !bloc.open) {
          bloc.open = true;
          ouvert = true;
        }
        bloc = bloc.parentElement;
      }
      if (ouvert) cible.scrollIntoView({ block: "start" });
    }
    ouvrir();
    window.addEventListener("hashchange", ouvrir);
    return () => window.removeEventListener("hashchange", ouvrir);
  }, []);
  return null;
}
