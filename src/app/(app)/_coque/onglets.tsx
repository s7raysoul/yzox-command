"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/kit/cn";
import { ONGLETS, entreeActive, type EntreeNav } from "./navigation";

/** Icône d'un onglet : pâlit le temps que la page demandée réponde. */
function IconeOnglet({ entree }: { entree: EntreeNav }) {
  const { pending } = useLinkStatus();
  const Icone = entree.icone;
  return <Icone aria-hidden className={cn("size-[26px] stroke-2 transition-opacity", pending && "opacity-50")} />;
}

/**
 * Barre des trois onglets du téléphone (maquette D) : Aujourd'hui, Chantiers, Chercher. Fixée en bas, au-dessus de la zone de
 * sécurité ; l'onglet de la page est en encre et en gras. Cachée sur ordinateur (le menu de gauche la remplace).
 */
export function Onglets() {
  const pathname = usePathname();
  const allumee = entreeActive(pathname, ONGLETS);
  return (
    <nav
      data-onglets
      aria-label="Navigation principale"
      style={{ viewTransitionName: "barre-onglets" }}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-filet bg-barre pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] lg:hidden"
    >
      <ul className="mx-auto flex h-(--tab-bar-height) max-w-xl items-center justify-around px-2">
        {ONGLETS.map((entree) => {
          const active = allumee === entree.href;
          return (
            <li key={entree.href}>
              <Link
                href={entree.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-13 min-w-[88px] flex-col items-center justify-center gap-[3px] rounded-menu px-2 text-second",
                  active ? "font-bold text-encre" : "font-semibold text-encre-2 hover:text-encre",
                )}
              >
                <IconeOnglet entree={entree} />
                {entree.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
