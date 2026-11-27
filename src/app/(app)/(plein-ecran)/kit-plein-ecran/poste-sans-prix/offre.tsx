"use client";

import { useRef, useState } from "react";
import { cn } from "@/kit/cn";
import { AideMateriel } from "./aide";
import { POSTES } from "./donnees";

// MAQUETTE : les postes à chiffrer d'une offre (_offre/postes-sans-prix.tsx : une désignation, une quantité, une case de prix de
// 128 px). L'aide tient en une ligne sous la quantité, à gauche de la case ; un appui ouvre le panneau du poste, avec la même
// aide que dans un devis. Le poste sans matériel (la régie) n'a rien.

const LISTE = ["fermacell", "3plis", "laine200", "regie"];

export function PostesDeLOffre({ ouvert }: { ouvert?: string }) {
  return (
    <ul className="rounded-carte bg-carte shadow-carte">
      {LISTE.map((id) => (
        <PosteAChiffrer key={id} id={id} ouvert={id === ouvert} />
      ))}
    </ul>
  );
}

function PosteAChiffrer({ id, ouvert }: { id: string; ouvert: boolean }) {
  const p = POSTES[id];
  const [prix, setPrix] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  return (
    <li className="border-b border-filet px-[18px] py-2.5 last:border-b-0">
      <p className="text-courant font-semibold">{`${p.position} · ${p.designation}`}</p>
      <div className="mt-1 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <span className="block text-second text-encre-2">{`${p.quantite} ${p.unite}`}</span>
          <AideMateriel poste={p} compact depart={ouvert ? "calcul" : "ligne"} prixTape={prix} onPrendre={setPrix} onTaperPrix={() => setTimeout(() => ref.current?.focus(), 30)} />
        </div>
        <label className="flex shrink-0 items-center gap-2">
          <span className="sr-only">{`Prix unitaire de ${p.position}`}</span>
          <input
            ref={ref}
            inputMode="decimal"
            placeholder="Prix CHF"
            value={prix}
            onChange={(e) => setPrix(e.target.value)}
            className={cn("min-h-12 w-32 rounded-[12px] border-[1.5px] bg-carte px-3 text-right text-[16px] text-encre", prix ? "border-filet-fort" : "border-presse-point")}
          />
        </label>
      </div>
    </li>
  );
}
