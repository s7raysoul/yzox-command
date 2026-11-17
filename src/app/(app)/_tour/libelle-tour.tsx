"use client";

import { useSyncExternalStore } from "react";
import { texteBoutonReprise } from "@/chantiers/tour";
import { cleEnCours, lireEnCours } from "./en-cours";

// Le mot du bouton de l'accueil (ergonome 2, N6) : « Faire le tour », ou « Reprendre le tour (4 sur 12) » quand un tour est
// commencé sur l'appareil (le tour en cours gardé dans l'onglet, _tour/en-cours.ts). Lu après l'arrivée de la page (le serveur
// ne voit pas l'onglet) : d'abord « Faire le tour », jamais une erreur.

const rien = () => () => {};

function lireOnglet(cle: string): string | null {
  try {
    return window.sessionStorage.getItem(cle);
  } catch {
    return null;
  }
}

export function LibelleTour({ jour, choix }: { jour: string; choix: string | null }) {
  const brut = useSyncExternalStore(
    rien,
    () => lireOnglet(cleEnCours(jour, choix)),
    () => null,
  );
  return <>{texteBoutonReprise(lireEnCours(brut)) ?? "Faire le tour"}</>;
}
