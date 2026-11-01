"use client";

import { Ellipsis } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { CountBadge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/dialog";
import { AccountActions } from "./account-menu";
import { PendingBar, PendingIcon } from "./link-pending";
import { ALL_PAGES, BADGE_LABELS, NAV_GROUPS, NEW_QUOTE_ITEM, SETTINGS_ITEM, TAB_HREFS, isActive, type NavCounts, type NavItem } from "./nav";

const TABS = TAB_HREFS.map((href) => ALL_PAGES.find((p) => p.href === href)!);
const MORE = ALL_PAGES.filter((p) => !TAB_HREFS.includes(p.href));
// Feuille « Menu » : mêmes groupes que la barre latérale, sans les pages déjà dans les onglets ; Paramètres à part.
const MORE_GROUPS = NAV_GROUPS.map((g) => ({ label: g.label, items: g.items.filter((p) => !TAB_HREFS.includes(p.href)) })).filter((g) => g.items.length > 0);

const tabClass = "relative flex h-(--tab-bar-height) min-w-0 flex-1 flex-col items-center justify-center gap-1 text-micro font-medium transition-colors";
const sheetRowClass = "flex h-12 w-full items-center gap-3 rounded-row px-3 text-left text-[15px] text-fg-2 hover:bg-surface-2 [&_.lucide]:text-muted";
const tileClass = "flex h-14 min-w-0 items-center gap-3 rounded-row px-3 text-[15px] font-medium transition-colors";

/** Barre d'onglets fixée en bas (téléphone et tablette) et feuille « Plus » avec les autres pages et le compte. */
export function TabBar({ counts, name, email }: { counts: NavCounts; name: string; email: string }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreActive = MORE.some((p) => isActive(pathname, p.href));
  const close = () => setMoreOpen(false);

  return (
    <>
      <nav
        aria-label="Navigation principale"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto flex max-w-xl">
          {TABS.map((tab) => {
            const active = isActive(pathname, tab.href);
            const Icon = tab.icon;
            return (
              <li key={tab.href} className="flex min-w-0 flex-1">
                <Link href={tab.href} aria-current={active ? "page" : undefined} className={cn(tabClass, active ? "text-accent" : "text-muted")}>
                  <span className="relative">
                    <PendingIcon>
                      <Icon className="size-[22px]" aria-hidden />
                    </PendingIcon>
                    {tab.badge && <CountBadge value={counts[tab.badge]} label={BADGE_LABELS[tab.badge]} className="absolute -top-1.5 left-3.5" />}
                  </span>
                  <span className={cn("max-w-full truncate", active && "text-fg")}>{tab.label}</span>
                  <PendingBar className="inset-x-4 bottom-0" />
                </Link>
              </li>
            );
          })}
          <li className="flex min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-current={moreActive ? "page" : undefined}
              className={cn(tabClass, moreActive ? "text-accent" : "text-muted")}
            >
              <Ellipsis className="size-[22px]" aria-hidden />
              <span className={cn(moreActive && "text-fg")}>Plus</span>
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onClose={close} title="Menu">
        <div className="min-h-0 overflow-y-auto px-4 pt-2 pb-4">
          {/* Le devis sur plans se lance d'ici au téléphone (l'accueil le propose seulement sur ordinateur). */}
          <div className="mt-1">
            <SheetTile page={NEW_QUOTE_ITEM} pathname={pathname} onNavigate={close} />
          </div>
          {MORE_GROUPS.map((group) => (
            <section key={group.label} className="mt-4">
              <h3 className="px-1 pb-2 font-sans text-small font-medium text-muted">{group.label}</h3>
              <ul className="grid grid-cols-2 gap-2">
                {group.items.map((page) => (
                  <li key={page.href} className="min-w-0">
                    <SheetTile page={page} pathname={pathname} onNavigate={close} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <ul className="mt-4 grid grid-cols-2 gap-2">
            <li className="min-w-0">
              <SheetTile page={SETTINGS_ITEM} pathname={pathname} onNavigate={close} />
            </li>
          </ul>
          <div className="mt-4 border-t border-line pt-3">
            <div className="flex items-center gap-3 px-3 pb-2">
              <Avatar name={name} />
              <div className="min-w-0">
                <p className="truncate text-[15px] font-medium">{name}</p>
                <p className="truncate text-small text-muted">{email}</p>
              </div>
            </div>
            <AccountActions itemClassName={sheetRowClass} onNavigate={close} />
          </div>
        </div>
      </Sheet>
    </>
  );
}

function SheetTile({ page, pathname, onNavigate }: { page: NavItem; pathname: string; onNavigate: () => void }) {
  const active = isActive(pathname, page.href);
  const Icon = page.icon;
  return (
    <Link
      href={page.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(tileClass, active ? "bg-accent-soft text-fg [&_.lucide]:text-accent" : "bg-surface-2 text-fg-2 hover:text-fg [&_.lucide]:text-muted")}
    >
      <Icon aria-hidden />
      <span className="truncate">{page.label}</span>
    </Link>
  );
}
