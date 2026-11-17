import { formatAmount } from "@/estimates/numbers";
import { ligneEscompte, ligneRabaisOptions, lignesDesTotaux, montantEcrit } from "@/quotes/lignes-totaux";
import type { quoteTotals, Remise } from "@/quotes/positions";

// « Le client lira » (Pour ce devis) : exactement les lignes de sa page et du PDF (lignesDesTotaux), TVA comprise, et
// « Total TTC sans option » quand le devis a des options, et la phrase du rabais en pour cent sur les options choisies. Vue pure, rendue aussi sans navigateur (test).

export function LeClientLira({ totaux, remise, options }: { totaux: ReturnType<typeof quoteTotals>; remise: Remise; /** Le nombre d'options du devis. */ options: number }) {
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
        <dt className="font-bold">{options > 0 ? "Total TTC sans option" : "Total TTC"}</dt>
        <dd className="text-right font-bold whitespace-nowrap tabular-nums">CHF {formatAmount(totaux.gross)}</dd>
      </dl>
      {ligneEscompte(totaux) && <p className="mt-1.5 text-second tabular-nums">{ligneEscompte(totaux)}</p>}
      {/* Rabais en pour cent et options : la phrase que lit le client, à la même place (décision du 17.11.2026). */}
      {ligneRabaisOptions(remise, options) && <p className="mt-1.5 text-second">{ligneRabaisOptions(remise, options)}</p>}
      {totaux.missing > 0 && (
        <p className="mt-1.5 text-second text-presse">Total sans {totaux.missing === 1 ? "le poste" : `les ${totaux.missing} postes`} au prix à confirmer.</p>
      )}
    </div>
  );
}
