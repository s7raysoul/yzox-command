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
 * Dans une colonne qui défile seule (tableau de l'ordinateur) : retient où elle était descendue, et l'y remet au retour par
 * l'historique (la fenêtre, elle, retrouve sa position d'elle-même). Posé dans la colonne ; ne dessine rien.
 */
export function RetenirDefilement({ nom }: { nom: string }) {
  const repere = useRef<HTMLSpanElement>(null);
  // Avant l'affichage (et avant que les listes ne remettent le drapeau à zéro, dans leurs effets) : la colonne est déjà pleine.
  useLayoutEffect(() => {
    const colonne = repere.current?.parentElement;
    if (!colonne) return;
    const cle = cleDe(`defilement:${nom}`);
    if (parHistorique) {
      try {
        const y = Number(sessionStorage.getItem(cle));
        if (Number.isFinite(y) && y > 0) colonne.scrollTop = y;
      } catch {
        // rien
      }
    }
    let image = 0;
    const retenir = () => {
      cancelAnimationFrame(image);
      image = requestAnimationFrame(() => {
        try {
          sessionStorage.setItem(cle, String(Math.round(colonne.scrollTop)));
        } catch {
          // rien
        }
      });
    };
    colonne.addEventListener("scroll", retenir, { passive: true });
    return () => {
      cancelAnimationFrame(image);
      colonne.removeEventListener("scroll", retenir);
    };
  }, [nom]);
  return <span ref={repere} hidden />;
}
