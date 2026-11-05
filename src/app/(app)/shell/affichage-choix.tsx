"use client";

import { useId } from "react";
import { cn } from "@/components/ui/cn";
import { checkClass, FormMessage } from "@/components/ui/field";
import type { Affichage } from "./affichage";
import { useAffichage } from "./coque";

const CHOIX: { value: Affichage; label: string }[] = [
  { value: "appareil", label: "Comme l'appareil" },
  { value: "clair", label: "Clair" },
  { value: "sombre", label: "Sombre" },
];

// Cartes radio de 44 px (vrais boutons radio masqués, anneau de focus sur la carte), cochée en sélection comme les autres
// groupes de choix ; « Comme l'appareil » passe sur deux lignes à 375 px plutôt que de déborder.
const choixClass = cn(
  "flex min-h-11 cursor-pointer items-center justify-center rounded-control border-[length:var(--trait-champ)] border-line-strong bg-surface px-2 py-1",
  "text-center text-small leading-tight font-medium text-fg transition-colors hover:border-faint hover:bg-surface-2",
  "peer-checked:border-accent peer-checked:bg-accent-soft",
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
);

/**
 * Réglage d'Affichage de cet appareil : thème de la coque et Soleil, sans bouton « Enregistrer » (chaque appui écrit le
 * cookie). Dans la feuille « Plus » et le panneau « Affichage » de Paramètres ; le choix coché suit l'état optimiste.
 */
export function AffichageChoix() {
  const { affichage, soleil, choisir, basculerSoleil, erreur } = useAffichage();
  const id = useId();

  return (
    <div className="max-w-xl">
      <h3 id={`${id}-titre`} className="px-3 pb-1 font-sans text-small font-medium text-muted">
        Affichage
      </h3>
      <div role="radiogroup" aria-labelledby={`${id}-titre`} className="grid grid-cols-3 gap-2">
        {CHOIX.map(({ value, label }) => (
          <label key={value} className="relative block min-w-0">
            <input
              type="radio"
              name={`${id}-theme`}
              value={value}
              checked={affichage === value}
              onChange={() => choisir(value)}
              className="peer sr-only"
            />
            <span className={choixClass}>{label}</span>
          </label>
        ))}
      </div>
      <label className="mt-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-control px-3 py-2.5 hover:bg-surface-2">
        <input
          type="checkbox"
          checked={soleil}
          onChange={basculerSoleil}
          aria-labelledby={`${id}-soleil`}
          aria-describedby={`${id}-aide`}
          className={cn(checkClass, "mt-0.5")}
        />
        <span className="min-w-0">
          <span id={`${id}-soleil`} className="block text-[15px] font-medium text-fg">
            Soleil
          </span>
          {/* La seconde moiti\u00e9 n'est vraie qu'au doigt (bloc 6 de globals.css) : \u00e0 la souris, Soleil ne change que les couleurs
              et le trait des champs. */}
          <span id={`${id}-aide`} className="block text-small text-muted">
            Pour lire dehors{"\u00a0"}: plus de contraste<span className="pointer-fine:hidden">, des boutons plus grands</span>.
          </span>
        </span>
      </label>
      {erreur && <FormMessage className="mt-2">{erreur}</FormMessage>}
    </div>
  );
}
