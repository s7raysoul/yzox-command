import Link from "next/link";
import { formatCount } from "@/estimates/numbers";
import { cn } from "./cn";
import { TabsScroller } from "./tabs-scroller";

export type FilterTab = { href: string; label: React.ReactNode; count?: number | null; active: boolean };

/**
 * Filtres en liens (onglets soulignés) : chaque onglet change un paramètre de l'adresse.
 * Toujours sur une ligne : défilement horizontal, avec un fondu sur le bord qui cache des onglets ;
 * l'onglet actif est ramené dans la vue à l'affichage. Actif à l'encre, comme la barre d'onglets et la case active d'un cartouche.
 */
export function FilterTabs({ tabs, label, className }: { tabs: FilterTab[]; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("min-w-0 border-b border-line", className)}>
      <TabsScroller className="scroll-fade-x -mb-px flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab, index) => (
          <Link
            key={index}
            href={tab.href}
            scroll={false}
            aria-current={tab.active ? "page" : undefined}
            className={cn(
              "relative inline-flex h-(--control-h) shrink-0 items-center gap-2 rounded-t-[8px] border-b-2 px-3 focus-visible:outline-offset-[-2px] text-small font-medium whitespace-nowrap transition-colors",
              tab.active ? "border-ink text-fg" : "border-transparent text-muted hover:border-line-strong hover:text-fg",
            )}
          >
            {tab.label}
            {tab.count != null && (
              <span
                className={cn(
                  "inline-grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-micro tabular-nums",
                  tab.active ? "bg-surface-2 text-fg" : "bg-surface-2 text-muted",
                )}
              >
                {formatCount(tab.count)}
              </span>
            )}
          </Link>
        ))}
      </TabsScroller>
    </nav>
  );
}
