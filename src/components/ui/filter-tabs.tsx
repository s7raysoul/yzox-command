import Link from "next/link";
import { cn } from "./cn";

export type FilterTab = { href: string; label: React.ReactNode; count?: number | null; active: boolean };

/**
 * Filtres en liens (segmented control) : chaque onglet change un paramètre de l'adresse.
 * Téléphone : défile horizontalement, avec un fondu sur le bord droit. Ordinateur : passe à la ligne si besoin.
 */
export function FilterTabs({ tabs, label, className }: { tabs: FilterTab[]; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("min-w-0", className)}>
      <div className="relative w-max max-w-full rounded-row border border-line bg-surface-2">
        <div className="flex gap-1 overflow-x-auto p-1 pr-6 [scrollbar-width:none] lg:flex-wrap lg:overflow-visible lg:pr-1">
          {tabs.map((tab, index) => (
            <Link
              key={index}
              href={tab.href}
              scroll={false}
              aria-current={tab.active ? "page" : undefined}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-2 rounded-[8px] px-3 text-small font-medium whitespace-nowrap transition-colors",
                tab.active ? "bg-surface text-fg ring-1 ring-line-strong" : "text-muted hover:bg-surface hover:text-fg",
              )}
            >
              {tab.label}
              {tab.count != null && (
                <span className={cn("tabular-nums", tab.active ? "text-fg-2" : "text-muted")}>{tab.count.toLocaleString("fr-CH")}</span>
              )}
            </Link>
          ))}
        </div>
        {/* Fondu du bord droit : signale qu'il reste des onglets à faire défiler. */}
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-6 rounded-r-row bg-linear-to-l from-surface-2 to-transparent lg:hidden" />
      </div>
    </nav>
  );
}
