"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CountBadge } from "@/components/ui/badge";
import { Brand } from "@/components/ui/brand";
import { cn } from "@/components/ui/cn";
import { ORIGINS, originHref } from "@/lib/origins";
import { AccountMenu } from "./account-menu";
import { PendingBar, PendingIcon } from "./link-pending";
import { ALL_PAGES, badgeLabel, NAV_GROUPS, SETTINGS_ITEM, isActive, type NavCounts, type NavItem } from "./nav";

/**
 * Page d'origine (`?depuis=`, src/lib/origins.ts) : sur une fiche ouverte depuis le Tri, l'élément « Tri » du menu est allumé,
 * sans aria-current (qui reste à la page affichée). Adresse du menu de l'origine, et non celle du retour : une fiche ouverte
 * depuis un architecte allume « Architectes ». null sans origine connue, et sur une page du menu, qui n'a pas de retour :
 * l'Agenda ouvert depuis l'accueil allume « Agenda », pas « Accueil ».
 */
export function useOriginHref(): string | null {
  const pathname = usePathname();
  const origin = originHref(useSearchParams().get("depuis"))?.origin;
  if (!origin || ALL_PAGES.some((page) => page.href === pathname)) return null;
  return ORIGINS[origin].href;
}

/** Élément du menu allumé : l'origine si la page en a une, sinon celui de la page affichée. */
export function isLit(pathname: string, href: string, origin: string | null) {
  return origin ? href === origin : isActive(pathname, href);
}

/** Texte lu sur l'élément allumé parce qu'il est la page d'origine, et non la page affichée. */
export const ORIGIN_SR_TEXT = " (page d'origine)";

function SidebarLink({ item, pathname, origin, counts }: { item: NavItem; pathname: string; origin: string | null; counts?: NavCounts }) {
  const current = isActive(pathname, item.href);
  const lit = isLit(pathname, item.href, origin);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={current ? "page" : undefined}
      className={cn(
        "relative flex h-(--control-h) items-center gap-3 rounded-control border px-3 text-[15px] transition-colors",
        // Allumé : feuille blanche à filet et trait d'encre à gauche (actif = encre), jamais le cadre fort d'un bouton secondaire.
        lit
          ? "border-line bg-surface font-medium text-fg shadow-[inset_2px_0_0_var(--ink)]"
          : "border-transparent text-fg-2 hover:bg-surface/70 hover:text-fg",
      )}
    >
      <PendingIcon>
        <Icon className={lit ? "text-fg" : "text-muted"} aria-hidden />
      </PendingIcon>
      <span className="min-w-0 flex-1 truncate">
        {item.label}
        {lit && !current && <span className="sr-only">{ORIGIN_SR_TEXT}</span>}
      </span>
      {item.badge && counts && <CountBadge value={counts[item.badge]} label={badgeLabel(item.badge, counts[item.badge])} />}
      <PendingBar className="inset-x-3 bottom-0" />
    </Link>
  );
}

/**
 * Menu latéral (ordinateur, 1024 px et plus), sur le papier de la page ; l'élément allumé est une feuille blanche à filet et
 * trait d'encre.
 */
export function Sidebar({ counts, name, email }: { counts: NavCounts; name: string; email: string }) {
  const pathname = usePathname();
  const origin = useOriginHref();
  return (
    <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-r border-line bg-bg lg:flex">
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
                  <SidebarLink item={item} pathname={pathname} origin={origin} counts={counts} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="shrink-0 space-y-1 border-t border-line p-3">
        <SidebarLink item={SETTINGS_ITEM} pathname={pathname} origin={origin} />
        <AccountMenu name={name} email={email} variant="sidebar" />
      </div>
    </aside>
  );
}
