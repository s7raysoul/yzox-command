import { formatAmount } from "@/estimates/numbers";
import { ligneEscompte, lignesDesTotaux, montantEcrit } from "@/quotes/lignes-totaux";
import type { quoteTotals, Remise } from "@/quotes/positions";

// « Le client lira » (Pour ce devis) : exactement les lignes de sa page et du PDF (lignesDesTotaux), TVA comprise, et
// « Total TTC sans option » quand le devis a des options. Vue pure, rendue aussi sans navigateur (test).

export function LeClientLira({ totaux, remise, options }: { totaux: ReturnType<typeof quoteTotals>; remise: Remise; options: boolean }) {
  return (
    <div className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">
      <p className="text-second font-bold text-encre-2">Le client lira</p>
      <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
        {lignesDesTotaux(totaux, remise).map((l) => (
          <div key={l.libelle} className="contents">
            <dt>{l.libelle}</dt>
            <dd className="text-right tabular-nums">{montantEcrit(l.montant)}</dd>
          </div>
        ))}
        <dt className="font-bold">{options ? "Total TTC sans option" : "Total TTC"}</dt>
        <dd className="text-right font-bold whitespace-nowrap tabular-nums">CHF {formatAmount(totaux.gross)}</dd>
      </dl>
      {ligneEscompte(totaux) && <p className="mt-1.5 text-second tabular-nums">{ligneEscompte(totaux)}</p>}
      {totaux.missing > 0 && (
        <p className="mt-1.5 text-second text-presse">Total sans {totaux.missing === 1 ? "le poste" : `les ${totaux.missing} postes`} au prix à confirmer.</p>
      )}
    </div>
  );
}
