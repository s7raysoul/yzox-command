"use client";

import { useEffect } from "react";

const VISIBLE_MS = 3000;
const INTERVAL_MS = 30 * 60_000;

/**
 * Signale la consultation à l'entreprise après 3 secondes de page visible (onglet au premier plan), au plus une fois par
 * 30 minutes dans ce navigateur : un aperçu de lien ou un onglet ouvert en arrière-plan ne compte pas.
 */
export function ViewBeacon({ token }: { token: string }) {
  useEffect(() => {
    const key = `devis-vue:${token.slice(0, 16)}`;
    try {
      const last = Number(localStorage.getItem(key));
      if (last && Date.now() - last < INTERVAL_MS) return;
    } catch {
      // Stockage indisponible (navigation privée) : le serveur limite aussi à une consultation par 30 minutes.
    }

    let timer: number | undefined;
    const send = () => {
      document.removeEventListener("visibilitychange", update);
      try {
        localStorage.setItem(key, String(Date.now()));
      } catch {}
      const url = `/devis/accepter/${token}/vue`;
      if (!navigator.sendBeacon?.(url)) void fetch(url, { method: "POST", keepalive: true }).catch(() => {});
    };
    function update() {
      if (document.visibilityState === "visible") timer ??= window.setTimeout(send, VISIBLE_MS);
      else if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [token]);
  return null;
}
