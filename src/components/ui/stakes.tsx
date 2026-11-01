import Link from "next/link";
import { formatChf } from "@/offers/outcomes";
import type { Stakes as StakesData } from "@/today/types";
import { cn } from "./cn";

type Cell = { label: string; href: string; amount: number; count: number; unit: [string, string]; empty: string };

/**
 * Ce qui est en jeu, en CHF HT : devis à signer, devis relus cette semaine, gagné ce mois. Cartouche à filets de trois
 * cases, chacune un lien vers le Suivi. auto : en rangées au téléphone, en colonnes dès 640 px ; column : toujours en rangées.
 * Montants réels seulement (notés dans le suivi ou calculés sur le devis), jamais une estimation.
 */
export function Stakes({ stakes, layout = "auto", className }: { stakes: StakesData; layout?: "auto" | "column"; className?: string }) {
  const cells: Cell[] = [
    { label: "À signer", href: "/suivi?etape=devis", ...stakes.toSign, unit: ["devis", "devis"], empty: "Aucun devis en attente" },
    { label: "Relus cette semaine", href: "/suivi?etape=devis", ...stakes.readWeek, unit: ["devis", "devis"], empty: "Aucun devis relu" },
    {
      label: `Gagné en ${stakes.wonMonth.month}`,
      href: "/suivi?etape=gagne",
      amount: stakes.wonMonth.amount,
      count: stakes.wonMonth.count,
      unit: ["chantier", "chantiers"],
      empty: "Rien encore ce mois-ci",
    },
  ];
  const columns = layout === "auto";

  return (
    <section
      aria-label="En jeu"
      className={cn(
        "grid min-w-0 overflow-hidden rounded-panel border border-line-strong bg-surface divide-y divide-line",
        columns && "sm:grid-cols-3 sm:divide-x sm:divide-y-0",
        className,
      )}
    >
      {cells.map((cell) => (
        <Link
          key={cell.label}
          href={cell.href}
          className={cn(
            // Anneau de focus à l'intérieur de la case : le cartouche arrondi (overflow-hidden) le couperait au bord.
            "flex min-w-0 items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-surface-2 focus-visible:outline-offset-[-2px]",
            columns && "sm:block sm:py-4",
          )}
        >
          <span className="min-w-0 text-small text-muted">{cell.label}</span>
          {cell.count > 0 ? (
            <span className={cn("block shrink-0 text-right", columns && "sm:mt-1 sm:text-left")}>
              <span className="block text-[20px] leading-[26px] font-semibold text-fg tabular-nums">
                {formatChf(cell.amount, { round: true })} <span className="text-small font-medium text-muted">HT</span>
              </span>
              <span className="block text-small text-muted tabular-nums">
                {cell.count} {cell.unit[cell.count > 1 ? 1 : 0]}
              </span>
            </span>
          ) : (
            <span className={cn("block shrink-0 text-right text-small text-muted", columns && "sm:mt-1 sm:text-left")}>{cell.empty}</span>
          )}
        </Link>
      ))}
    </section>
  );
}
