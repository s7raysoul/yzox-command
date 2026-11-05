"use client";

import { Children } from "react";
import { cn } from "./cn";

export type BarrePouceProps = {
  /** page : fixe au-dessus de la barre d'onglets au téléphone, collée en bas à l'ordinateur ; feuille : collée au bas d'une Sheet. */
  place?: "page" | "feuille";
  /** Une ligne au-dessus des boutons (retour d'action, erreur) : zone aria-live. */
  message?: React.ReactNode;
  /** 1 à 3 boutons, le principal en dernier (Button ou ButtonLink, className = barrePouceClass(...)). */
  children: React.ReactNode;
  className?: string;
};

// Colonnes selon le nombre de boutons : le principal, en dernier, est le plus large.
const COLONNES = ["grid-cols-1", "grid-cols-1", "grid-cols-[1fr_1.6fr]", "grid-cols-[1fr_1fr_1.3fr]"];

/**
 * Barre du pouce : les gestes d'une page ou d'une feuille au bas de l'écran, sous le pouce. Fixe au téléphone (une barre
 * collée remonterait au milieu d'une page courte) ; sa place est réservée en bas de main par --barre-pouce-reserve (bloc 8 de
 * globals.css). Un seul bouton principal (la barre est une zone). Hauteur au doigt : 81 px, 105 en Soleil.
 */
export function BarrePouce({ place = "page", message, children, className }: BarrePouceProps) {
  const count = Math.min(3, Children.toArray(children).length);
  const feuille = place === "feuille";
  return (
    <div
      data-barre-pouce={place}
      className={cn(
        feuille
          ? "sticky bottom-0 z-20 -mx-5 flex flex-col"
          : "z-20 flex flex-col max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(var(--tab-bar-height)+1px+env(safe-area-inset-bottom))] lg:sticky lg:bottom-0",
        className,
      )}
    >
      <div aria-live="polite">{message}</div>
      {/* items-end : en Soleil, les secondaires (64 px) s'alignent au bas du principal (88 px). */}
      <div
        className={cn(
          "grid items-end gap-2 border-t border-line bg-surface px-5",
          feuille ? "pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]" : "py-2",
          COLONNES[count],
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Ligne de message au-dessus des boutons : une seule ligne (titre complet en info-bulle), avec un geste facultatif (« Annuler »). */
export function BarrePouceMessage({ tone = "info", action, children }: { tone?: "info" | "erreur"; action?: React.ReactNode; children: React.ReactNode }) {
  const erreur = tone === "erreur";
  return (
    <div
      className={cn("flex min-h-12 items-center gap-3 border-t border-line bg-surface-2 px-5 py-1.5 text-small", erreur ? "text-danger" : "text-fg-2")}
    >
      {erreur && <span className="h-4 w-3 shrink-0 rounded-[2px] barrage" aria-hidden />}
      <span className="min-w-0 flex-1 line-clamp-1" title={typeof children === "string" ? children : undefined}>
        {children}
      </span>
      {action && <span className="-my-1 shrink-0">{action}</span>}
    </div>
  );
}

/** Hauteur et allure d'un bouton de la barre : principal → h-(--barre-pouce-principal-h) ; secondaire → h-(--barre-pouce-h) ;
 *  w-full min-w-0, gap-1.5, max-lg:px-2, text-body ; le libellé est dans un <span className="truncate">. */
export function barrePouceClass(rang: "principal" | "secondaire"): string {
  return cn(rang === "principal" ? "h-(--barre-pouce-principal-h)" : "h-(--barre-pouce-h)", "w-full min-w-0 gap-1.5 max-lg:px-2 text-body");
}
