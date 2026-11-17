"use client";

import { useCallback, useSyncExternalStore } from "react";
import { avecPasse, clesAnciennes, lirePasses } from "./passes";

// Les passés du jour, lus et écrits dans le stockage de l'appareil (passes.ts). Lecture protégée : stockage refusé (navigation
// privée, réglage) = aucune passée, le tour marche quand même. null tant que l'appareil n'a pas été lu (rendu du serveur).

const ECOUTE = "tour:passes";

function abonner(rappel: () => void) {
  window.addEventListener("storage", rappel);
  window.addEventListener(ECOUTE, rappel);
  return () => {
    window.removeEventListener("storage", rappel);
    window.removeEventListener(ECOUTE, rappel);
  };
}

function lireBrut(cle: string): string {
  try {
    return window.localStorage.getItem(cle) ?? "";
  } catch {
    return "";
  }
}

function ecrire(cle: string, jour: string, liste: readonly string[] | null) {
  try {
    const stockage = window.localStorage;
    const toutes = Array.from({ length: stockage.length }, (_, i) => stockage.key(i)).filter((k): k is string => Boolean(k));
    for (const k of clesAnciennes(toutes, jour)) stockage.removeItem(k);
    if (liste && liste.length > 0) stockage.setItem(cle, JSON.stringify(liste));
    else stockage.removeItem(cle);
  } catch {
    // Stockage refusé : rien n'est gardé, le tour continue (les passées reviendront au prochain tour).
  }
  window.dispatchEvent(new Event(ECOUTE));
}

export function usePasses(cle: string, jour: string) {
  const brut = useSyncExternalStore(
    abonner,
    () => lireBrut(cle),
    () => null,
  );
  const passes = brut === null ? null : lirePasses(brut);
  const ajouter = useCallback((c: string) => ecrire(cle, jour, avecPasse(lirePasses(lireBrut(cle)), c)), [cle, jour]);
  const oublier = useCallback(() => ecrire(cle, jour, null), [cle, jour]);
  return { passes, ajouter, oublier };
}
