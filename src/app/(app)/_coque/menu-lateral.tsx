"use client";

import { Plus, Scale } from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Marque } from "@/brand/marque";
import { BoutonLien } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { COMPARER_UN_DEVIS, NOUVEAU_DEVIS, ONGLETS_MENU, entreeActive, outilsPour, type EntreeNav } from "./navigation";

function IconeMenu({ entree }: { entree: EntreeNav }) {
  const { pending } = useLinkStatus();
  const Icone = entree.icone;
  return <Icone aria-hidden className={cn("size-[22px] stroke-2 transition-opacity", pending && "opacity-50")} />;
}

function EntreeMenu({ entree, active }: { entree: EntreeNav; active: boolean }) {
  return (
    <li>
      <Link
        href={entree.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-12 w-full items-center gap-3 rounded-menu px-3.5 text-courant font-semibold transition-colors",
          active ? "bg-carte-2 text-encre" : "text-encre-2 hover:bg-carte-2/60 hover:text-encre",
        )}
      >
        <IconeMenu entree={entree} />
        {entree.label}
      </Link>
    </li>
  );
}

/**
 * Menu de gauche de l'ordinateur (maquette D) : la marque, Aujourd'hui, Chantiers, Chercher, un filet, les outils, et
 * « Nouveau devis » en bas (et, pour un administrateur, « Comparer un devis » dessous). Fixe pendant que la page défile.
 */
export function MenuLateral({ administrateur = false }: { /** « Devis à comparer » : administrateurs seulement. */ administrateur?: boolean }) {
  const outils = outilsPour(administrateur);
  const allumee = entreeActive(usePathname(), [...ONGLETS_MENU, ...outils]);
  return (
    <aside data-menu-lateral className="sticky top-0 hidden h-dvh w-[240px] shrink-0 flex-col border-r border-filet bg-barre px-3.5 pt-5 pb-6 lg:flex">
      <Marque taille="menu" className="mx-2 mb-4" />
      <nav aria-label="Navigation principale" className="min-h-0 flex-1 overflow-y-auto">
        <ul className="space-y-1">
          {ONGLETS_MENU.map((entree) => (
            <EntreeMenu key={entree.href} entree={entree} active={allumee === entree.href} />
          ))}
        </ul>
        <hr className="mx-2.5 my-3 border-filet" />
        <ul className="space-y-1">
          {outils.map((entree) => (
            <EntreeMenu key={entree.href} entree={entree} active={allumee === entree.href} />
          ))}
        </ul>
      </nav>
      <BoutonLien href={NOUVEAU_DEVIS.href} icone={Plus} large className="mt-4">
        {NOUVEAU_DEVIS.label}
      </BoutonLien>
      {administrateur && (
        <BoutonLien href={COMPARER_UN_DEVIS.href} icone={Scale} variante="secondaire" taille="compacte" large className="mt-2">
          {COMPARER_UN_DEVIS.label}
        </BoutonLien>
      )}
    </aside>
  );
}
