"use client";

import { Plus, Search } from "lucide-react";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { Marque } from "@/brand/marque";
import { RondLien } from "@/kit/bouton";
import { rechercheClass } from "@/kit/champ";
import { usePalette } from "../shell/command-palette";
import { ChoixEntreprise } from "./choix-entreprise";
import { NOUVEAU_DEVIS } from "./navigation";

const rien = () => () => {};

/**
 * Les pastilles d'entreprise ne servent à rien sur une page commune à tout le groupe (les prix d'achat, le carnet des
 * architectes : le même pour toutes les entreprises) : elles n'y sont pas montrées.
 */
// « Devis à comparer » : l'entreprise se choisit dans l'écran même (à quels prix comparer), pas par les pastilles.
const PAGES_DU_GROUPE = ["/prix-achat", "/architectes", "/a-comparer"];
export const pageDuGroupe = (chemin: string | null) => Boolean(chemin && PAGES_DU_GROUPE.some((p) => chemin === p || chemin.startsWith(`${p}/`)));

/** ⌘ K sur Mac, Ctrl K ailleurs (Mac au rendu serveur). */
function useRaccourci() {
  return useSyncExternalStore(
    rien,
    () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘ K" : "Ctrl K"),
    () => "⌘ K",
  );
}

/**
 * En-tête du téléphone (maquette D) : la marque, le « + » du nouveau devis sur plans, puis les pastilles d'entreprise.
 * Il défile avec la page ; seuls les onglets restent fixés en bas.
 */
export function EnTeteTelephone() {
  const duGroupe = pageDuGroupe(usePathname());
  return (
    <header className="pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex items-center gap-2.5 pt-2 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))]">
        <Marque />
        <span className="flex-1" />
        <RondLien href={NOUVEAU_DEVIS.href} icone={Plus} label={NOUVEAU_DEVIS.labelLong} variante="flottant" />
      </div>
      {duGroupe ? <div className="pb-1" /> : <ChoixEntreprise className="px-4 pt-3.5 pb-2" />}
    </header>
  );
}

/** Haut de la page sur ordinateur : les pastilles d'entreprise à gauche, la recherche à droite (elle ouvre la palette). */
export function EnTeteOrdinateur() {
  const { openPalette } = usePalette();
  const raccourci = useRaccourci();
  const duGroupe = pageDuGroupe(usePathname());
  return (
    <header className="hidden items-start justify-between gap-5 px-7 pt-[22px] lg:flex">
      {duGroupe ? <span className="flex-1" /> : <ChoixEntreprise forme="ligne" className="min-w-0 flex-1 py-0.5" />}
      <button
        type="button"
        onClick={openPalette}
        data-recherche
        aria-keyshortcuts="Meta+K Control+K"
        // 220 px jusqu'à 1536 px d'écran : les cinq pastilles des entreprises tiennent à côté dès 1280 px.
        className={rechercheClass("w-[220px] shrink-0 2xl:w-[340px]")}
      >
        <Search aria-hidden />
        {/* Jusqu'à 1536 px, la recherche est plus étroite : un mot court, jamais un libellé coupé. */}
        <span className="min-w-0 flex-1 truncate">
          <span className="2xl:hidden">Chercher</span>
          <span className="hidden 2xl:inline">Chantier, commune, n° de devis</span>
        </span>
        <kbd className="shrink-0 rounded-[8px] bg-carte-2 px-2 py-0.5 font-app text-second font-semibold text-encre-2">{raccourci}</kbd>
      </button>
    </header>
  );
}
