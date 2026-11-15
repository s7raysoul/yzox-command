"use client";

import { Search } from "lucide-react";
import { rechercheClass } from "@/kit/champ";
import { usePalette } from "@/app/(app)/shell/command-palette";

/** Champ de recherche de la page Chercher : ouvre la recherche existante (palette), qui cherche chantiers, communes et devis. */
export function OuvrirRecherche({ className }: { className?: string }) {
  const { openPalette } = usePalette();
  return (
    <button type="button" data-recherche onClick={openPalette} className={rechercheClass(className)}>
      <Search aria-hidden />
      <span className="min-w-0 flex-1 truncate">Chantier, commune, n° de devis</span>
    </button>
  );
}
