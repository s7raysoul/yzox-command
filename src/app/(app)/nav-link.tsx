"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const ICONS = {
  home: "M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9",
  projects: "M4 5h16M4 12h16M4 19h10",
  inbox: "M4 13h4l2 3h4l2-3h4M4 13l2-8h12l2 8v6H4v-6Z",
  companies: "M4 21V7l8-4 8 4v14M9 21v-5h6v5M8 10h.01M12 10h.01M16 10h.01M8 13.5h.01M12 13.5h.01M16 13.5h.01",
  pipeline: "M4 4h4v16H4V4ZM10 4h4v11h-4V4ZM16 4h4v6h-4V4Z",
  chart: "M4 4v16h16M8 16v-4M12 16V8M16 16v-6",
  architect: "M12 3v2M10 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M11 8.8 6 21M13 8.8 18 21M7.8 16.5h8.4",
  calendar: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM4 10h16M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01",
  map: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14",
  team: "M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M6.5 7.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7",
  settings: "M4 6h8M16 6h4M4 12h2M10 12h10M4 18h11M19 18h1M12 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M15 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
} as const;

export type NavIcon = keyof typeof ICONS;

function Icon({ name }: { name: NavIcon }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

export function NavLink({
  href,
  icon,
  children,
  badge,
}: {
  href: string;
  icon: NavIcon;
  children: React.ReactNode;
  badge?: number;
}) {
  const pathname = usePathname();
  const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
  const ref = useRef<HTMLAnchorElement>(null);

  // Rangée horizontale (téléphone) : le lien actif est centré dans la rangée, sans faire défiler la page.
  useEffect(() => {
    const link = ref.current;
    const row = link?.parentElement;
    if (!active || !link || !row || row.scrollWidth <= row.clientWidth) return;
    const offset = link.getBoundingClientRect().left - row.getBoundingClientRect().left;
    row.scrollLeft += offset - (row.clientWidth - link.offsetWidth) / 2;
  }, [active]);

  return (
    <Link
      ref={ref}
      href={href}
      aria-current={active ? "page" : undefined}
      className={`group flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active
          ? "bg-white/[0.07] text-sidebar-fg shadow-[inset_2px_0_0_var(--accent)]"
          : "text-sidebar-muted hover:bg-white/[0.04] hover:text-sidebar-fg"
      }`}
    >
      <span className={active ? "text-accent" : "text-sidebar-muted group-hover:text-sidebar-fg"}>
        <Icon name={icon} />
      </span>
      <span>{children}</span>
      {badge ? (
        <span className="ml-auto rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white tabular-nums">
          {badge}
        </span>
      ) : null}
    </Link>
  );
}
