"use client";

import { Search } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Brand } from "@/components/ui/brand";
import { AccountMenu } from "./account-menu";
import { usePalette } from "./command-palette";
import { EntrepriseBouton, EntrepriseSelecteur } from "./entreprise-choix";
import { SoleilButton } from "./soleil-button";

const noop = () => () => {};

/** ⌘ sur Mac, Ctrl ailleurs (Mac par défaut au rendu serveur). */
function useShortcutLabel() {
  return useSyncExternalStore(
    noop,
    () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘ K" : "Ctrl K"),
    () => "⌘ K",
  );
}

/**
 * Barre du haut : recherche, choix d'entreprise et Soleil (ordinateur) ; marque, choix d'entreprise, Soleil, recherche et
 * compte (téléphone). Le choix y est sur toutes les pages, à côté du contenu qu'il filtre.
 */
export function TopBar({ name, email }: { name: string; email: string }) {
  const { openPalette } = usePalette();
  const shortcut = useShortcutLabel();

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md max-lg:pt-[env(safe-area-inset-top)]">
      {/* Téléphone et tablette ; en paysage, marges élargies hors de l'encoche (zones de sécurité). */}
      <div className="flex h-14 items-center justify-between gap-3 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] lg:hidden">
        {/* Lien de la marque à 44 px de haut au doigt, comme les autres cibles de la barre. */}
        <Brand className="inline-flex min-h-11 items-center" />
        <div className="flex items-center gap-1">
          <EntrepriseBouton />
          <SoleilButton />
          <button
            type="button"
            onClick={openPalette}
            className="grid size-(--control-h) place-items-center rounded-full text-fg-2 hover:bg-surface-2"
            aria-label="Rechercher"
          >
            <Search className="size-5" aria-hidden />
          </button>
          <AccountMenu name={name} email={email} variant="compact" />
        </div>
      </div>

      {/* Ordinateur : le champ de recherche a le bord des champs (2 px en Soleil) ; son raccourci, un simple filet. */}
      <div className="mx-auto hidden h-16 w-full max-w-[1280px] items-center px-10 lg:flex">
        <button
          type="button"
          onClick={openPalette}
          aria-keyshortcuts="Meta+K Control+K"
          className="flex h-10 w-full max-w-[460px] min-w-0 items-center gap-3 rounded-control border-[length:var(--trait-champ)] border-line-strong bg-surface px-3 text-left text-[15px] text-muted transition-colors hover:border-faint"
        >
          <Search aria-hidden />
          <span className="min-w-0 flex-1 truncate">Rechercher un projet, une commune, un n° de dossier…</span>
          <kbd className="rounded-[6px] border border-line px-1.5 py-0.5 font-sans text-micro text-muted">{shortcut}</kbd>
        </button>
        {/* Le champ de recherche rétrécit (min-w-0 : son texte se tronque) ; le choix d'entreprise garde sa largeur, son nom ne se
            tronque qu'au-delà de 360 px. */}
        <div className="ml-auto flex shrink-0 items-center gap-2 pl-4">
          <EntrepriseSelecteur />
          <SoleilButton />
        </div>
      </div>
    </header>
  );
}
