"use client";

import { useEffect } from "react";

/** Ouvre les blocs repliés (<details>) qui contiennent la partie « id », puis y fait défiler la page. */
function ouvrirPartie(id: string) {
  if (!id) return;
  const cible = document.getElementById(id);
  if (!cible) return;
  let bloc: HTMLElement | null = cible;
  while (bloc) {
    if (bloc instanceof HTMLDetailsElement && !bloc.open) bloc.open = true;
    bloc = bloc.parentElement;
  }
  // La page y va (de nouveau) : le bloc ouvert a pu changer la hauteur de ce qui est au-dessus.
  cible.scrollIntoView({ block: "start" });
}

/**
 * Les liens des autres écrans visent une partie d'un outil (« /entreprises/…#documents », « /parametres#collecte ») : quand cette
 * partie est un bloc replié (Repli, <details>), il s'ouvre à l'arrivée et à chaque changement d'ancre, puis la page y défile.
 * Tous les navigateurs n'ouvrent pas un <details> visé par l'ancre ; ce composant le fait pour eux. Il ne rend rien.
 * Un lien de la page vers une de ses parties (<Link href="#envoi">) change l'ancre par l'historique, sans « hashchange » et pas
 * tout de suite : la partie visée est lue sur le lien appuyé lui-même.
 */
export function OuvrirAncre() {
  useEffect(() => {
    const depuisAdresse = () => ouvrirPartie(decodeURIComponent(window.location.hash.slice(1)));
    function apresAppui(e: MouseEvent) {
      const lien = (e.target as Element | null)?.closest?.("a[href]");
      if (!(lien instanceof HTMLAnchorElement) || !lien.hash) return;
      if (lien.pathname !== window.location.pathname || lien.origin !== window.location.origin) return;
      const id = decodeURIComponent(lien.hash.slice(1));
      // Après le défilement du lien lui-même : la page finit sur la partie ouverte.
      window.setTimeout(() => ouvrirPartie(id), 50);
    }
    depuisAdresse();
    window.addEventListener("hashchange", depuisAdresse);
    document.addEventListener("click", apresAppui);
    return () => {
      window.removeEventListener("hashchange", depuisAdresse);
      document.removeEventListener("click", apresAppui);
    };
  }, []);
  return null;
}
