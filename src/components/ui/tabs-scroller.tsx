"use client";

import { useEffect, useRef } from "react";

/** Rangée d'onglets qui défile : amène l'onglet actif dans la vue s'il est caché (téléphone, longues listes). */
export function TabsScroller({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = ref.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !active) return;
    const rowBox = row.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    if (box.left >= rowBox.left && box.right <= rowBox.right) return;
    // Centre l'onglet actif, sans animation (pas de mouvement non demandé).
    row.scrollLeft += box.left - rowBox.left - (rowBox.width - box.width) / 2;
  });

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
