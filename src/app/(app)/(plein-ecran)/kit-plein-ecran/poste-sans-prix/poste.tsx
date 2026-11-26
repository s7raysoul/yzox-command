"use client";

import { Calculator } from "lucide-react";
import { useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";

// MAQUETTE : le poste d'un devis sans prix (les champs du panneau d'un poste, panneau-poste.tsx, tels quels) et la ligne d'aide
// sous le prix. Le prix d'achat seul ne remplit jamais la case : un appui ouvre le calcul en lignes lisibles, puis « Prendre »
// ou « Non ». Rien ne s'affiche quand aucun article des factures ne colle au poste. Tout reste dans cette page.

const CHAMP = "w-full rounded-champ border-2 border-filet-fort bg-carte px-4 text-[17px] text-encre placeholder:text-encre-3 focus:border-encre focus-visible:outline-none";

const EXEMPLE = {
  // Un vrai article des factures (Gétaz-Miauton, payé le 14.10.2026) ; le poste voisin et son matériel sont des exemples.
  materiel: { nom: "Fermacell 15 mm", prix: 20.75, quand: "payé le 14 oct." },
  voisin: { nom: "Plaque Fermacell 12.5 mm vissée", prix: 41.75, materiel: 15.2 },
};

const chf = (n: number) => n.toFixed(2);

export function PosteSansPrix({ ouvert: ouvertAuDepart = false }: { ouvert?: boolean }) {
  const [ouvert, setOuvert] = useState(ouvertAuDepart);
  const [prix, setPrix] = useState("");
  const [refuse, setRefuse] = useState(false);
  const propose = Math.round((EXEMPLE.voisin.prix - EXEMPLE.voisin.materiel + EXEMPLE.materiel.prix) * 100) / 100;

  return (
    <div className="px-3 pt-3">
      <Carte as="section" aria-label="Poste 3" className="px-[18px] pt-3 pb-5">
        <h1 className="mb-4 text-titre-panneau font-bold">Poste 3</h1>
        <div className="flex flex-col gap-4">
          <div>
            <label htmlFor="m-designation" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
              Désignation
            </label>
            <textarea id="m-designation" rows={3} defaultValue="Doublage en plaques Fermacell 15 mm, vissées sur ossature existante, joints compris" className={cn(CHAMP, "min-h-24 py-3 leading-normal")} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="m-quantite" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
                Quantité
              </label>
              <input id="m-quantite" inputMode="decimal" defaultValue="42" className={cn(CHAMP, "min-h-13")} />
            </div>
            <div>
              <label htmlFor="m-prix" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
                Prix CHF le m²
              </label>
              <input
                id="m-prix"
                inputMode="decimal"
                value={prix}
                onChange={(e) => setPrix(e.target.value)}
                placeholder="Prix"
                aria-describedby="m-aide"
                className={cn(CHAMP, "min-h-13", !prix && "border-presse-point")}
              />
            </div>
          </div>

          {/* La ligne d'aide : une seule, sous le prix ; le matériel payé, et le geste qui propose un prix. Partie dès qu'un prix est tapé
              ou que « Non » a été choisi. */}
          {!prix && !refuse && (
            <div id="m-aide" className="-mt-2">
              {!ouvert ? (
                <p className="mx-1 flex flex-wrap items-center gap-x-1.5 text-second text-encre-2">
                  <span>
                    Matériel : <b className="font-bold text-encre">{chf(EXEMPLE.materiel.prix)} CHF le m²</b> ({EXEMPLE.materiel.quand})
                  </span>
                  <span aria-hidden>·</span>
                  <button type="button" onClick={() => setOuvert(true)} className="-my-3 min-h-11 font-bold text-action-texte hover:underline">
                    Proposer un prix
                  </button>
                </p>
              ) : (
                <div className="rounded-tuile bg-carte-2 px-4 pt-3 pb-4">
                  <p className="flex items-center gap-2 text-second font-bold text-encre-2">
                    <Calculator aria-hidden className="size-4 stroke-2" />
                    Un prix tiré du poste voisin
                  </p>
                  <dl className="mt-2 text-courant">
                    <div className="flex items-baseline justify-between gap-3 py-1">
                      <dt className="min-w-0">
                        Poste voisin de votre bibliothèque
                        <span className="block text-second text-encre-2">{EXEMPLE.voisin.nom}, posé</span>
                      </dt>
                      <dd className="shrink-0 font-semibold tabular-nums">{chf(EXEMPLE.voisin.prix)}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 py-1">
                      <dt>− son matériel</dt>
                      <dd className="shrink-0 font-semibold tabular-nums">{chf(EXEMPLE.voisin.materiel)}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 py-1">
                      <dt className="min-w-0">
                        + ce matériel
                        <span className="block text-second text-encre-2">
                          {EXEMPLE.materiel.nom}, {EXEMPLE.materiel.quand}
                        </span>
                      </dt>
                      <dd className="shrink-0 font-semibold tabular-nums">{chf(EXEMPLE.materiel.prix)}</dd>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-3 border-t-2 border-encre pt-2">
                      <dt className="font-bold">= le prix proposé</dt>
                      <dd className="shrink-0 text-titre-carte font-extrabold tabular-nums">{chf(propose)} CHF le m²</dd>
                    </div>
                  </dl>
                  <div className="mt-3 flex gap-2">
                    <Bouton taille="compacte" className="flex-1" onClick={() => setPrix(chf(propose))}>
                      {`Prendre ${chf(propose)}`}
                    </Bouton>
                    <Bouton
                      variante="secondaire"
                      taille="compacte"
                      className="flex-1 bg-carte! hover:bg-filet!"
                      onClick={() => {
                        setOuvert(false);
                        setRefuse(true);
                      }}
                    >
                      Non
                    </Bouton>
                  </div>
                </div>
              )}
            </div>
          )}

          <p className="-mt-2 mx-1 text-second text-encre-2">
            {prix ? (
              <>
                42 m² : <b className="text-encre">CHF {chf(42 * Number(prix))}</b> hors TVA
              </>
            ) : (
              "Sans prix, le devis ne peut pas partir."
            )}
          </p>
        </div>
      </Carte>
    </div>
  );
}
