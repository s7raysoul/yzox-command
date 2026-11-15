"use client";

import { ChevronRight } from "lucide-react";
import type { Material } from "@/brand/material";
import { Sceau } from "@/components/ui/sceau";
import { useEntreprise } from "@/app/(app)/shell/entreprise-choix";

/**
 * Rangée « Ailleurs » de l'en-tête de l'accueil, avec une entreprise choisie : ce qui attend les autres entreprises, et le
 * retour à « Toutes les entreprises » d'un appui. Hauteur fixe de 44 px, quels que soient le nom et les nombres : une ligne,
 * texte court jusqu'à 1280 px (le long, coupé dans la colonne de 1024 px, y cachait « dont 1 client »), long au-delà, entier
 * dans l'info-bulle. Pas d'aria-label : le nom lu est le texte affiché, suivi d'une phrase masquée ; le court, qui ne nomme
 * pas l'entreprise, est précédé de « Vous travaillez pour {X}. » (le long commence déjà par « Pour {X}. »). Pas de rouge : ce sont des
 * choses à faire, pas une échéance du jour. sceau : celui de l'entreprise du rendu, gardé jusqu'à la page redessinée sans la
 * rangée.
 */
export function AilleursRangee({
  textes,
  sceau,
}: {
  textes: { court: string; long: string; luAvant: string; luApres: string };
  sceau: { letters: string; material: Material };
}) {
  const { choisir } = useEntreprise();
  return (
    <button
      type="button"
      onClick={() => choisir(null)}
      title={textes.long}
      className="mt-2 flex h-11 w-full min-w-0 items-center gap-2.5 rounded-control border border-line bg-surface px-3 text-left transition-colors hover:bg-surface-2"
    >
      <Sceau letters={sceau.letters} material={sceau.material} size={20} />
      <span className="min-w-0 flex-1 truncate text-small text-fg-2">
        <span className="xl:hidden">
          <span className="sr-only">{textes.luAvant} </span>
          {textes.court}
        </span>
        <span className="max-xl:hidden">{textes.long}</span>
        <span className="sr-only"> {textes.luApres}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
    </button>
  );
}
