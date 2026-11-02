import Link from "next/link";
import { formatCount } from "@/estimates/numbers";
import type { Stakes as StakesData } from "@/today/types";
import { cn } from "./cn";
import { Montant } from "./montant";
import { cartoucheClass } from "./page-cartouche";

/** Case « À signer » vide : aucun devis que le client peut signer en ligne (texte repris par le cartouche du Suivi). */
export const TO_SIGN_EMPTY = "Aucun devis signable en ligne";

/** Sous-ligne des devis remis en main propre qui attendent une réponse : « 1 devis remis en main propre ». */
export function handedLine(count: number) {
  return `${formatCount(count)} devis remis en main propre`;
}

type Cell = { label: string; href: string; amount: number; count: number; unit: [string, string]; empty: string; sub?: string | null };

/** Lien direct vers la feuille du devis quand la case n'en compte qu'un, sinon vers la vue du Suivi. */
function suiviHref(count: number, quoteId: string | null | undefined, view: string) {
  return count === 1 && quoteId ? `/suivi?devis=${quoteId}` : `/suivi?vue=${view}`;
}

/**
 * Ce qui est en jeu, en CHF HT : devis à signer en ligne, devis relus cette semaine, gagné ce mois. Cartouche à filets de trois
 * cases, chacune un lien vers le Suivi (vers la feuille du devis quand la case n'en compte qu'un). auto : en rangées au
 * téléphone, en colonnes dès 640 px ; column : toujours en rangées.
 * Montants réels seulement (notés dans le suivi, acceptés ou calculés sur le devis), jamais une estimation.
 */
export function Stakes({ stakes, layout = "auto", className }: { stakes: StakesData; layout?: "auto" | "column"; className?: string }) {
  const { toSign, readWeek, wonMonth, handed } = stakes;
  // Aucun devis signable : les devis remis en main propre qui attendent sont dits, et la case y mène.
  const handedCount = toSign.count === 0 ? handed.count : 0;
  const cells: Cell[] = [
    {
      label: "À signer",
      href:
        toSign.count > 0
          ? suiviHref(toSign.count, toSign.quoteId, "a-signer")
          : handedCount > 0
            ? handedCount === 1 && handed.quoteId
              ? `/suivi?devis=${handed.quoteId}`
              : "/suivi"
            : "/suivi?vue=a-signer",
      amount: toSign.amount,
      count: toSign.count,
      unit: ["devis", "devis"],
      empty: TO_SIGN_EMPTY,
      sub: handedCount > 0 ? handedLine(handedCount) : null,
    },
    {
      label: "Relus cette semaine",
      href: suiviHref(readWeek.count, readWeek.quoteId, "relus"),
      amount: readWeek.amount,
      count: readWeek.count,
      unit: ["devis", "devis"],
      empty: "Aucun devis relu",
    },
    {
      label: `Gagné en ${wonMonth.month}`,
      href: "/suivi?vue=gagne-mois",
      amount: wonMonth.amount,
      count: wonMonth.count,
      unit: ["chantier", "chantiers"],
      empty: "Rien encore ce mois-ci",
    },
  ];
  const columns = layout === "auto";

  return (
    <section aria-label="En jeu" className={cn(cartoucheClass, columns && "sm:grid-cols-3", className)}>
      {cells.map((cell) => (
        <Link
          key={cell.label}
          href={cell.href}
          className={cn(
            // Anneau de focus à l'intérieur de la case : le cartouche arrondi (overflow-hidden) le couperait au bord.
            "flex min-w-0 items-center justify-between gap-4 bg-surface px-5 py-3.5 transition-colors hover:bg-surface-2 focus-visible:outline-offset-[-2px]",
            columns && "sm:block sm:py-4",
          )}
        >
          <span className="min-w-0 text-small text-muted">{cell.label}</span>
          {cell.count > 0 ? (
            <span className={cn("block shrink-0 text-right", columns && "sm:mt-1 sm:text-left")}>
              <Montant value={cell.amount} tax="HT" size="l" round className="block text-fg" />
              <span className="block text-small text-muted tabular-nums">
                {formatCount(cell.count)} {cell.unit[cell.count > 1 ? 1 : 0]}
              </span>
            </span>
          ) : (
            <span className={cn("block min-w-0 text-right text-small", columns && "sm:mt-1 sm:text-left")}>
              <span className="block text-muted">{cell.empty}</span>
              {cell.sub && <span className="block text-muted">{cell.sub}</span>}
            </span>
          )}
        </Link>
      ))}
    </section>
  );
}
