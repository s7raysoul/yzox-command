"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CountBadge } from "@/components/ui/badge";
import { Brand } from "@/components/ui/brand";
import { cn } from "@/components/ui/cn";
import { AccountMenu } from "./account-menu";
import { PendingBar, PendingIcon } from "./link-pending";
import { BADGE_LABELS, NAV_GROUPS, SETTINGS_ITEM, isActive, type NavCounts, type NavItem } from "./nav";

function SidebarLink({ item, pathname, counts }: { item: NavItem; pathname: string; counts?: NavCounts }) {
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] transition-colors",
        active ? "bg-accent-soft font-medium text-fg" : "text-fg-2 hover:bg-surface-2 hover:text-fg",
      )}
    >
      <PendingIcon>
        <Icon className={active ? "text-accent" : "text-muted"} aria-hidden />
      </PendingIcon>
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.badge && counts && <CountBadge value={counts[item.badge]} label={BADGE_LABELS[item.badge]} />}
      <PendingBar className="inset-x-3 bottom-0" />
    </Link>
  );
}

/** Menu latéral (ordinateur, 1024 px et plus). */
export function Sidebar({ counts, name, email }: { counts: NavCounts; name: string; email: string }) {
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-r border-line bg-surface lg:flex">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Brand />
      </div>
      <nav aria-label="Navigation principale" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="mt-5 first:mt-2">
            <p className="px-3 pb-1.5 text-micro font-medium text-muted">{group.label}</p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.href}>
                  <SidebarLink item={item} pathname={pathname} counts={counts} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="shrink-0 space-y-1 border-t border-line p-3">
        <SidebarLink item={SETTINGS_ITEM} pathname={pathname} />
        <AccountMenu name={name} email={email} variant="sidebar" />
      </div>
    </aside>
  );
}
