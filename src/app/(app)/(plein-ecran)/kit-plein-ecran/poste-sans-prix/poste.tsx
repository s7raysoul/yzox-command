"use client";

import { useRef, useState } from "react";
import { formatAmount } from "@/estimates/numbers";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { AideMateriel, type Depart } from "./aide";
import { POSTES } from "./donnees";

// MAQUETTE : le panneau d'un poste du devis (les champs de panneau-poste.tsx, tels quels) et l'aide juste sous le champ Prix.
// Au téléphone, le clavier des chiffres couvre la moitié basse : l'aide tient en deux lignes sous la case, au-dessus du clavier.

const CHAMP = "w-full rounded-champ border-2 border-filet-fort bg-carte px-4 text-[17px] text-encre placeholder:text-encre-3 focus:border-encre focus-visible:outline-none";

export function PosteDuDevis({ posteId, depart, clavier = false }: { posteId: string; depart: Depart; clavier?: boolean }) {
  const poste = POSTES[posteId];
  const [prix, setPrix] = useState("");
  const prixRef = useRef<HTMLInputElement>(null);
  const total = Number(prix.replace(",", "."));

  return (
    <Carte as="section" aria-label={`Poste ${poste.rang}`} className="px-[18px] pt-3 pb-5">
      <h1 className="mb-4 text-titre-panneau font-bold">{`Poste ${poste.rang}`}</h1>
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor="m-designation" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
            Désignation
          </label>
          <textarea id="m-designation" rows={3} defaultValue={poste.designation} className={cn(CHAMP, "min-h-24 py-3 leading-normal")} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="m-quantite" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
              Quantité
            </label>
            <input id="m-quantite" inputMode="decimal" defaultValue={poste.quantite} className={cn(CHAMP, "min-h-13")} />
          </div>
          <div>
            <label htmlFor="m-prix" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
              {`Prix CHF ${poste.unite === "h" ? "l'heure" : `le ${poste.unite}`}`}
            </label>
            <input
              id="m-prix"
              ref={prixRef}
              inputMode="decimal"
              value={prix}
              onChange={(e) => setPrix(e.target.value)}
              placeholder="Prix"
              // La capture « clavier ouvert » : le curseur est dans la case, comme quand le panneau s'ouvre sur un prix à donner.
              data-clavier={clavier || undefined}
              className={cn(CHAMP, "min-h-13", !prix && "border-presse-point", clavier && "border-encre")}
            />
          </div>
        </div>

        {/* L'aide : juste sous la case, avant le total. */}
        <div className="-mt-2 empty:hidden">
          <AideMateriel poste={poste} depart={depart} prixTape={prix} onPrendre={setPrix} onTaperPrix={() => setTimeout(() => prixRef.current?.focus(), 30)} />
        </div>

        <p className="-mt-2 mx-1 text-second text-encre-2">
          {prix && Number.isFinite(total) ? (
            <>
              {`${poste.quantite} ${poste.unite} : `}
              <b className="text-encre">{`CHF ${formatAmount(poste.quantite * total)}`}</b> hors TVA
            </>
          ) : (
            "Sans prix, le devis ne peut pas partir."
          )}
        </p>
      </div>
    </Carte>
  );
}
