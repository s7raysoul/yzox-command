"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Les services publics répondent en 0,1 à 0,2 s : 3 s après la réponse, la lecture planifiée par after() est écrite.
const DELAY_MS = 3000;

/**
 * Première visite d'une fiche sans cache du lieu (rendu seulement quand la page vient de planifier la lecture) : un seul
 * nouveau rendu 3 s plus tard, qui lit le cache écrit après la réponse. Onglet caché à ce moment : le rendu attend son retour
 * au premier plan. Le composant reste monté pendant ce rendu : l'effet ne repart pas, et un cache encore absent attend la
 * visite suivante.
 */
export function LieuRefresh() {
  const router = useRouter();

  // router est stable : l'effet ne s'exécute qu'une fois par montage.
  useEffect(() => {
    let done = false;
    function refresh() {
      if (done) return;
      done = true;
      router.refresh();
    }
    function onVisible() {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", onVisible);
      refresh();
    }
    const timer = setTimeout(() => {
      if (document.visibilityState === "visible") refresh();
      else document.addEventListener("visibilitychange", onVisible);
    }, DELAY_MS);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  return null;
}
