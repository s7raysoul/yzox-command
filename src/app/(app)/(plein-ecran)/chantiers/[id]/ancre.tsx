"use client";

import { useEffect } from "react";

// Un lien qui vise une section repliée de la page d'un chantier (« …#offres », « …#notes ») l'ouvre et la montre : sans cela, on
// arriverait sur un titre fermé, sans voir ce qu'on venait chercher.
export function OuvrirAncre() {
  useEffect(() => {
    const ouvrir = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const cible = id ? document.getElementById(id) : null;
      if (!cible) return;
      if (cible instanceof HTMLDetailsElement) cible.open = true;
      // La page arrive par morceaux : le saut natif vers l'ancre a pu avoir lieu avant la section. On y va une fois montée.
      cible.scrollIntoView({ block: "start" });
    };
    ouvrir();
    window.addEventListener("hashchange", ouvrir);
    return () => window.removeEventListener("hashchange", ouvrir);
  }, []);
  return null;
}
