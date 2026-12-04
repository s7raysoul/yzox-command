"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { cn } from "./cn";

/**
 * Une pastille qui s'allume et s'éteint d'un appui (« Ajoutés à la main », « De A à Z ») : même allure que FiltreLien, mais un
 * vrai bouton à bascule (aria-pressed), parce que plusieurs peuvent être allumées à la fois. L'appui mène à l'adresse qui
 * garde le choix (`href`), sans remonter la page ; pendant le chargement, la pastille reste où elle est, un peu pâlie.
 * Posée dans une rangée Filtres (un élément de liste).
 */
export function FiltreBascule({ href, allume, children }: { href: string; allume: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <li className="shrink-0">
      <button
        type="button"
        aria-pressed={allume}
        aria-busy={enCours || undefined}
        onClick={() => demarrer(() => router.push(href, { scroll: false }))}
        className={cn(
          "inline-flex min-h-12 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold whitespace-nowrap transition-opacity motion-reduce:transition-none",
          "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
          allume ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte",
          enCours && "opacity-70",
        )}
      >
        {children}
      </button>
    </li>
  );
}
