"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

type BadgeNavigator = Navigator & { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/**
 * Nombre de choses à faire sur l'icône de l'application (navigateurs qui le permettent), remis à jour à chaque changement ;
 * et ouverture de la page d'une alerte touchée quand le service worker ne peut pas naviguer lui-même (fenêtre non contrôlée).
 */
export function AppBadge({ count }: { count: number | null }) {
  const router = useRouter();

  useEffect(() => {
    // null : le nombre n'est pas encore lu (la pastille d'avant reste).
    if (count === null) return;
    const nav = navigator as BadgeNavigator;
    try {
      void (count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.())?.catch(() => {});
    } catch {
      // Pastille non prise en charge (iOS hors application installée) : rien à faire.
    }
  }, [count]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const container = navigator.serviceWorker;
    function onMessage(event: MessageEvent) {
      const data: unknown = event.data;
      if (!data || typeof data !== "object" || (data as { type?: unknown }).type !== "naviguer") return;
      const raw = (data as { url?: unknown }).url;
      if (typeof raw !== "string") return;
      let url: URL;
      try {
        url = new URL(raw, window.location.origin);
      } catch {
        return;
      }
      // Seulement une page de l'application : une adresse d'un autre site est ignorée.
      if (url.origin !== window.location.origin) return;
      router.push(`${url.pathname}${url.search}${url.hash}`);
    }
    container.addEventListener("message", onMessage);
    // Les messages arrivés avant l'écoute attendent ce signal pour être remis.
    container.startMessages();
    return () => container.removeEventListener("message", onMessage);
  }, [router]);

  return null;
}
