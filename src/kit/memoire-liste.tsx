"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Appelle avant toute chose quand l'utilisateur va en arrière ou en avant dans l'historique (flèches du navigateur, ou rond
 * retour) : avant que le routeur de Next.js ne dessine la page retrouvée. Next.js 16 passe par l'API Navigation quand le
 * navigateur l'a (évènement « navigate » de type traverse, bien avant popstate) ; sinon par popstate, écouté en capture
 * pour passer avant son propre écouteur. Renvoie de quoi se désabonner.
 */
export function quandHistorique(rappel: () => void): () => void {
  const nav = (window as unknown as { navigation?: EventTarget }).navigation;
  const surNavigation = (e: Event) => {
    if ((e as Event & { navigationType?: string }).navigationType === "traverse") rappel();
  };
  nav?.addEventListener("navigate", surNavigation);
  window.addEventListener("popstate", rappel, { capture: true });
  return () => {
    nav?.removeEventListener("navigate", surNavigation);
    window.removeEventListener("popstate", rappel, { capture: true });
  };
}

// Ce qu'une liste montrait (« Voir la suite » déplié), retenu pour le retour : quand on revient à la liste par l'historique
// (flèche du navigateur, ou rond retour qui revient en arrière), elle se rouvre dépliée comme on l'a laissée, et la position
// revient au même endroit. Une visite ordinaire (onglet, lien) et le premier chargement de la page la montrent repliée.

const CLE = "liste:depliee:";

/** La page en cours d'affichage a été atteinte par l'historique (retour ou avant). */
let parHistorique = false;
if (typeof window !== "undefined") quandHistorique(() => (parHistorique = true));

function cleDe(nom: string) {
  return `${CLE}${window.location.pathname}${window.location.search}:${nom}`;
}

/**
 * Le nombre de lignes montrées d'une liste (« Voir la suite » ajoute un paquet). Au retour par l'historique, celui qu'elle
 * montrait quand on l'a quittée ; sinon un paquet. nom : la liste dans la page (une étape, « à trier »…).
 */
export function useDepliee(nom: string, paquet: number): [number, () => void] {
  const [montrees, setMontrees] = useState(() => {
    if (!parHistorique) return paquet;
    try {
      const retenu = Number(sessionStorage.getItem(cleDe(nom)));
      return Number.isFinite(retenu) && retenu > paquet ? retenu : paquet;
    } catch {
      return paquet;
    }
  });
  // Après l'affichage, la navigation n'est plus « par l'historique » (une visite suivante repart repliée).
  useEffect(() => {
    parHistorique = false;
  }, []);
  const plus = () => {
    const n = montrees + paquet;
    setMontrees(n);
    try {
      sessionStorage.setItem(cleDe(nom), String(n));
    } catch {
      // stockage bloqué : la liste reviendra simplement repliée
    }
  };
  return [montrees, plus];
}

/**
 * La position retenue par RetenirDefilement pour cette adresse (même nom), ou null : pour une liste qui se complète après
 * l'affichage (le routeur a resservi une page plus courte) et doit se reposer ensuite au même endroit.
 */
export function positionRetenue(nom: string): number | null {
  try {
    const y = Number(sessionStorage.getItem(cleDe(`defilement:${nom}`)));
    return Number.isFinite(y) && y > 0 ? y : null;
  } catch {
    return null;
  }
}

/**
 * Dans une colonne qui défile seule (tableau de l'ordinateur) : retient où elle était descendue, et l'y remet au retour par
 * l'historique. Posé dans la colonne ; ne dessine rien.
 *
 * fenetre : la même chose pour la page entière (la liste Chantiers au téléphone). Le navigateur ne retrouve la position de lui-
 * même que si la page revient de la mémoire du routeur ; après un geste (la page relue côté serveur), le retour passe par
 * l'écran d'attente, trop court, et la page remontait tout en haut (contrôle d'ensemble, G7). La position retenue la remet.
 */
export function RetenirDefilement({ nom, fenetre = false }: { nom: string; fenetre?: boolean }) {
  const repere = useRef<HTMLSpanElement>(null);
  // Avant l'affichage (et avant que les listes ne remettent le drapeau à zéro, dans leurs effets) : la colonne est déjà pleine.
  useLayoutEffect(() => {
    const colonne = fenetre ? null : repere.current?.parentElement;
    if (!fenetre && !colonne) return;
    const lire = () => (fenetre ? window.scrollY : (colonne?.scrollTop ?? 0));
    const poser = (y: number) => (fenetre ? window.scrollTo(0, y) : colonne && (colonne.scrollTop = y));
    // L'adresse lue à chaque fois : un filtre change l'adresse sans remonter la page (« 4 et 5 » a sa propre position).
    const cle = () => cleDe(`defilement:${nom}`);
    let image = 0;
    if (parHistorique) {
      try {
        const y = Number(sessionStorage.getItem(cle()));
        if (Number.isFinite(y) && y > 0) {
          poser(y);
          // La fenêtre : encore une fois à l'image suivante, après la remise en place du routeur.
          if (fenetre) image = requestAnimationFrame(() => poser(y));
        }
      } catch {
        // rien
      }
    }
    const retenir = () => {
      cancelAnimationFrame(image);
      image = requestAnimationFrame(() => {
        try {
          sessionStorage.setItem(cle(), String(Math.round(lire())));
        } catch {
          // rien
        }
      });
    };
    const cible: Window | HTMLElement = fenetre ? window : colonne!;
    cible.addEventListener("scroll", retenir, { passive: true });
    return () => {
      cancelAnimationFrame(image);
      cible.removeEventListener("scroll", retenir);
    };
  }, [nom, fenetre]);
  return <span ref={repere} hidden />;
}
