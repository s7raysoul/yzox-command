"use client";

import { useSyncExternalStore } from "react";

// « Bordereau téléchargé le … » (étape 14, points 7 et 10) : en attendant que le serveur garde la date du téléchargement avec
// le chiffrage (demandé au développeur), elle est gardée dans ce navigateur seulement. Une lecture impossible (navigation
// privée, stockage bloqué) : comme jamais téléchargé ; rien ne casse.

const cle = (estimateId: string) => `erigo:bordereau-telecharge:${estimateId}`;
const ecouteurs = new Set<() => void>();

/** Note le téléchargement du bordereau rempli de ce chiffrage (maintenant). */
export function noterBordereauTelecharge(estimateId: string, le = new Date().toISOString()) {
  try {
    window.localStorage.setItem(cle(estimateId), le);
  } catch {
    // Stockage bloqué : rien n'est gardé.
  }
  for (const f of ecouteurs) f();
}

function lire(estimateId: string): string | null {
  try {
    return window.localStorage.getItem(cle(estimateId));
  } catch {
    return null;
  }
}

/** La date du dernier téléchargement du bordereau rempli de ce chiffrage, dans ce navigateur ; null : jamais (ou inconnu). */
export function useBordereauTelecharge(estimateId: string | null): string | null {
  return useSyncExternalStore(
    (f) => {
      ecouteurs.add(f);
      window.addEventListener("storage", f);
      return () => {
        ecouteurs.delete(f);
        window.removeEventListener("storage", f);
      };
    },
    () => (estimateId ? lire(estimateId) : null),
    () => null,
  );
}
