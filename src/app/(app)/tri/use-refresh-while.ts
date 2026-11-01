"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Rafraîchit la page (données du serveur) toutes les 4 secondes tant que active est vrai, pendant 3 minutes au plus :
 * le temps qu'un message commun en préparation soit rédigé. Onglet masqué : rien n'est demandé.
 * key : la fenêtre de 3 minutes repart quand elle change (nouvelle rédaction lancée pendant qu'une autre est en cours).
 */
export function useRefreshWhile(active: boolean, { every = 4000, max = 180_000, key = "" }: { every?: number; max?: number; key?: string } = {}) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > max) window.clearInterval(timer);
      else if (document.visibilityState === "visible") router.refresh();
    }, every);
    return () => window.clearInterval(timer);
  }, [active, key, every, max, router]);
}
