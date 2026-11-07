"use client";

import { Ellipsis } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { CountBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/dialog";
import { AccountActions } from "./account-menu";
import { AffichageChoix } from "./affichage-choix";
import { EntrepriseChoixListe, useEntreprise } from "./entreprise-choix";
import { PendingBar, PendingIcon } from "./link-pending";
import { ALL_PAGES, badgeLabel, NAV_GROUPS, NEW_QUOTE_ITEM, SETTINGS_ITEM, TAB_HREFS, isActive, type NavCounts, type NavItem } from "./nav";
import { ORIGIN_SR_TEXT, isLit, useOriginHref } from "./sidebar";

const TABS = TAB_HREFS.map((href) => ALL_PAGES.find((p) => p.href === href)!);
const MORE = ALL_PAGES.filter((p) => !TAB_HREFS.includes(p.href));
// Feuille « Menu » : mêmes groupes que la barre latérale, sans les pages déjà dans les onglets ; Paramètres à part. Un groupe
// d'un seul élément n'a pas de titre (« Au quotidien » n'y garde qu'« Agenda ») : un titre au-dessus d'une ligne ne range rien.
const MORE_GROUPS = NAV_GROUPS.map((g) => ({ label: g.label, items: g.items.filter((p) => !TAB_HREFS.includes(p.href)) })).filter((g) => g.items.length > 0);

// Onglet allumé à l'encre, avec un trait de 2 px au-dessus (actif = encre, comme la barre latérale et les onglets de filtre).
const tabClass = "relative flex h-(--tab-bar-height) min-w-0 flex-1 flex-col items-center justify-center gap-1 text-micro font-medium transition-colors";
const tabLitClass = "text-fg before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:bg-ink";
// Lignes de 48 px de la feuille « Plus » (pages et compte) ; la ligne allumée est en encre sur surface-2.
const sheetRowBase = "flex h-12 w-full items-center gap-3 rounded-row px-3 text-left text-[15px] hover:bg-surface-2";
const sheetRowClass = cn(sheetRowBase, "text-fg-2 [&_.lucide]:text-muted");

/** Barre d'onglets fixée en bas (téléphone et tablette) et feuille « Plus » avec les autres pages et le compte. */
export function TabBar({ counts, name, email }: { counts: NavCounts; name: string; email: string }) {
  const pathname = usePathname();
  const origin = useOriginHref();
  const [moreOpen, setMoreOpen] = useState(false);
  const { entreprises } = useEntreprise();
  // « Plus » mène aux autres pages et au devis sur plans : il est l'onglet de ces pages.
  const moreCurrent = MORE.some((p) => isActive(pathname, p.href)) || isActive(pathname, NEW_QUOTE_ITEM.href);
  const moreLit = origin ? MORE.some((p) => p.href === origin) : moreCurrent;
  const close = () => setMoreOpen(false);

  return (
    <>
      {/* Nom de transition : pendant la révélation d'une page (Revele), la barre reste au-dessus du contenu qui entre (globals.css). */}
      <nav
        aria-label="Navigation principale"
        style={{ viewTransitionName: "barre-onglets" }}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto flex max-w-xl">
          {TABS.map((tab) => {
            const current = isActive(pathname, tab.href);
            const lit = isLit(pathname, tab.href, origin);
            const Icon = tab.icon;
            return (
              <li key={tab.href} className="flex min-w-0 flex-1">
                <Link href={tab.href} aria-current={current ? "page" : undefined} className={cn(tabClass, lit ? tabLitClass : "text-muted")}>
                  <span className="relative">
                    <PendingIcon>
                      <Icon className="size-[22px]" aria-hidden />
                    </PendingIcon>
                    {tab.badge && <CountBadge value={counts[tab.badge]} label={badgeLabel(tab.badge, counts[tab.badge])} className="absolute -top-1.5 left-3.5" />}
                  </span>
                  <span className="max-w-full truncate">
                    {tab.label}
                    {lit && !current && <span className="sr-only">{ORIGIN_SR_TEXT}</span>}
                  </span>
                  <PendingBar className="inset-x-4 top-0" />
                </Link>
              </li>
            );
          })}
          <li className="flex min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-current={moreCurrent ? "page" : undefined}
              className={cn(tabClass, moreLit ? tabLitClass : "text-muted")}
            >
              <Ellipsis className="size-[22px]" aria-hidden />
              <span>
                Plus
                {moreLit && !moreCurrent && <span className="sr-only">{ORIGIN_SR_TEXT}</span>}
              </span>
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onClose={close} title="Menu">
        <div className="min-h-0 overflow-y-auto px-4 pt-2 pb-4">
          {/* Le devis sur plans se lance d'ici au téléphone (l'accueil le propose seulement sur ordinateur). */}
          <div className="mt-1 flex">
            <ButtonLink
              href={NEW_QUOTE_ITEM.href}
              onClick={close}
              variant="primary"
              icon={<NEW_QUOTE_ITEM.icon aria-hidden />}
              aria-current={isActive(pathname, NEW_QUOTE_ITEM.href) ? "page" : undefined}
              className="h-12 w-full"
            >
              {NEW_QUOTE_ITEM.label}
            </ButtonLink>
          </div>
          {MORE_GROUPS.map((group) => (
            <section key={group.label} className="mt-4">
              {group.items.length > 1 && <h3 className="px-3 pb-1 font-sans text-small font-medium text-muted">{group.label}</h3>}
              <ul>
                {group.items.map((page) => (
                  <li key={page.href}>
                    <SheetRow page={page} pathname={pathname} origin={origin} counts={counts} onNavigate={close} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {/* Réglages de cet appareil, entre les pages et Paramètres : ils changent à l'appui, la feuille reste ouverte. Le choix
              d'entreprise n'y est qu'un second accès (le premier : le bouton de la barre du haut), sous le bas de l'écran ; il
              s'annonce dans la feuille (le reste de la page est inerte), et la clé le remonte à chaque ouverture. */}
          {entreprises.length >= 2 && (
            <section className="mt-4">
              <EntrepriseChoixListe key={moreOpen ? "ouverte" : "fermee"} feuille />
            </section>
          )}
          <section className="mt-4">
            <AffichageChoix />
          </section>
          <div className="mt-4 border-t border-line pt-2">
            <SheetRow page={SETTINGS_ITEM} pathname={pathname} origin={origin} onNavigate={close} />
            <div className="flex items-center gap-3 px-3 pt-3 pb-2">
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

/** Ligne de 48 px de la feuille « Plus » ; l'élément allumé suit la même règle que la barre latérale (origine d'abord). */
function SheetRow({
  page,
  pathname,
  origin,
  counts,
  onNavigate,
}: {
  page: NavItem;
  pathname: string;
  origin: string | null;
  counts?: NavCounts;
  onNavigate: () => void;
}) {
  const current = isActive(pathname, page.href);
  const lit = isLit(pathname, page.href, origin);
  const Icon = page.icon;
  return (
    <Link
      href={page.href}
      onClick={onNavigate}
      aria-current={current ? "page" : undefined}
      className={cn(sheetRowBase, lit ? "bg-surface-2 font-medium text-fg" : "text-fg-2 [&_.lucide]:text-muted")}
    >
      <Icon aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        {page.label}
        {lit && !current && <span className="sr-only">{ORIGIN_SR_TEXT}</span>}
      </span>
      {page.badge && counts && <CountBadge value={counts[page.badge]} label={badgeLabel(page.badge, counts[page.badge])} />}
    </Link>
  );
}
