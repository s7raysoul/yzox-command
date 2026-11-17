"use client";

import { SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { Panneau } from "@/kit/panneau";

export type GroupeFiltre = { label: string; choix: { href: string; texte: string; pris: boolean }[] };

function Pilules({ groupe, onChoisir, surPanneau = false }: { groupe: GroupeFiltre; onChoisir?: () => void; surPanneau?: boolean }) {
  return (
    <nav aria-label={groupe.label} className="flex flex-wrap gap-2">
      {groupe.choix.map((c) => (
        <Link
          key={c.href + c.texte}
          href={c.href}
          scroll={false}
          onClick={onChoisir}
          aria-current={c.pris ? "page" : undefined}
          className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-second font-bold", c.pris ? "bg-encre text-fond" : surPanneau ? "bg-carte-2 text-encre hover:bg-filet" : "bg-carte text-encre shadow-carte hover:bg-carte-2")}
        >
          {c.texte}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Filtres de la carte : sorte, canton, période. Ordinateur : les pilules en ligne. Téléphone : un bouton « Filtres » (nombre
 * de filtres posés) et la phrase de ce qui est montré ; le panneau monte du bas, chaque choix ferme le panneau.
 */
export function FiltresCarte({ groupes, actifs, phrase }: { groupes: GroupeFiltre[]; actifs: number; phrase: string }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <div className="flex items-center gap-3 lg:hidden">
        <Bouton variante="secondaire" taille="compacte" icone={SlidersHorizontal} onClick={() => setOuvert(true)} aria-haspopup="dialog" className="bg-carte shadow-carte">
          {actifs > 0 ? `Filtres (${actifs})` : "Filtres"}
        </Bouton>
        <p className="min-w-0 text-second text-encre-2">{phrase}</p>
      </div>
      <div className="hidden flex-wrap gap-x-8 gap-y-3 lg:flex">
        {groupes.map((g) => (
          <div key={g.label} className="space-y-1.5">
            <p className="px-1 text-second font-semibold text-encre-2">{g.label}</p>
            <Pilules groupe={g} />
          </div>
        ))}
      </div>
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} titre="Filtres de la carte">
        <div className="space-y-4">
          {groupes.map((g) => (
            <div key={g.label} className="space-y-2">
              <p className="text-second font-semibold text-encre-2">{g.label}</p>
              <Pilules groupe={g} onChoisir={() => setOuvert(false)} surPanneau />
            </div>
          ))}
        </div>
      </Panneau>
    </>
  );
}
