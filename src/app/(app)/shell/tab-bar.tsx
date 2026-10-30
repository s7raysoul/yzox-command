"use client";

import { ChevronRight, Ellipsis } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { CountBadge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/dialog";
import { AccountActions } from "./account-menu";
import { ALL_PAGES, TAB_HREFS, isActive } from "./nav";

const TABS = TAB_HREFS.map((href) => ALL_PAGES.find((p) => p.href === href)!);
const MORE = ALL_PAGES.filter((p) => !TAB_HREFS.includes(p.href));

const tabClass = "relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-micro font-medium transition-colors";
const sheetRowClass = "flex h-12 w-full items-center gap-3 rounded-row px-3 text-left text-[15px] text-fg-2 hover:bg-surface-2 [&_.lucide]:text-muted";

/** Barre d'onglets fixée en bas (téléphone et tablette) et feuille « Plus » avec les autres pages et le compte. */
export function TabBar({ toValidate, name, email }: { toValidate: number; name: string; email: string }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreActive = MORE.some((p) => isActive(pathname, p.href));
  const close = () => setMoreOpen(false);

  return (
    <>
      <nav
        aria-label="Navigation principale"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto flex max-w-xl">
          {TABS.map((tab) => {
            const active = isActive(pathname, tab.href);
            const Icon = tab.icon;
            return (
              <li key={tab.href} className="flex min-w-0 flex-1">
                <Link href={tab.href} aria-current={active ? "page" : undefined} className={cn(tabClass, active ? "text-accent" : "text-muted")}>
                  <span className="relative">
                    <Icon className="size-[22px]" aria-hidden />
                    {tab.badge && <CountBadge value={toValidate} label="à valider" className="absolute -top-1.5 left-3.5" />}
                  </span>
                  <span className={cn("max-w-full truncate", active && "text-fg")}>{tab.label}</span>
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

      <Sheet open={moreOpen} onClose={close} title="Plus">
        <div className="min-h-0 overflow-y-auto px-3 pt-2 pb-4">
          <ul>
            {MORE.map((page) => {
              const active = isActive(pathname, page.href);
              const Icon = page.icon;
              return (
                <li key={page.href}>
                  <Link
                    href={page.href}
                    onClick={close}
                    aria-current={active ? "page" : undefined}
                    className={cn(sheetRowClass, active && "bg-accent-soft text-fg [&_.lucide]:text-accent")}
                  >
                    <Icon aria-hidden />
                    <span className="flex-1">{page.label}</span>
                    <ChevronRight className="size-4 text-faint" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 border-t border-line pt-3">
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
