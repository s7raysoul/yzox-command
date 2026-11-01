"use client";

import { useEffect, useSyncExternalStore } from "react";

// Petits réglages propres à ce navigateur (guide vu, avis déjà montré) : tout accès au stockage est protégé, car il peut
// être indisponible (navigation privée, stockage bloqué). Sans stockage, l'écran marche quand même.

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function read(kind: "local" | "session", key: string) {
  try {
    return (kind === "local" ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

function write(kind: "local" | "session", key: string, value: string) {
  try {
    (kind === "local" ? localStorage : sessionStorage).setItem(key, value);
  } catch {
    // Stockage indisponible : le choix vaut pour la page ouverte seulement.
  }
}

const GUIDE_KEY = "yzox:tri-guide";
// Choix gardé en mémoire quand le stockage refuse l'écriture (le guide ne revient pas avant le prochain chargement).
let guideDismissed = false;

/** Guide de première visite : affiché jusqu'à « Compris » ou à la première décision dans ce navigateur. Masqué au rendu serveur. */
export function useFirstVisitGuide(): [boolean, () => void] {
  const visible = useSyncExternalStore(
    subscribe,
    () => !guideDismissed && read("local", GUIDE_KEY) !== "1",
    () => false,
  );
  const dismiss = () => {
    guideDismissed = true;
    write("local", GUIDE_KEY, "1");
    listeners.forEach((listener) => listener());
  };
  return [visible, dismiss];
}

// Décision prise une fois par chargement : l'avis reste visible jusqu'au prochain, même après avoir été noté comme vu.
const onceDecisions = new Map<string, boolean>();

/**
 * Avis à montrer une seule fois par session de navigation (sessionStorage) : true si l'avis n'a pas encore été vu.
 * shown : l'avis est réellement affiché, il est alors noté comme vu pour la suite de la session.
 */
export function useOncePerSession(key: string, shown: boolean) {
  const allowed = useSyncExternalStore(
    subscribe,
    () => {
      if (!onceDecisions.has(key)) onceDecisions.set(key, read("session", key) !== "1");
      return onceDecisions.get(key)!;
    },
    () => false,
  );
  useEffect(() => {
    if (allowed && shown) write("session", key, "1");
  }, [allowed, shown, key]);
  return allowed;
}
