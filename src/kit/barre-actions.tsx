"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { rondClass } from "./bouton";
import { cn } from "./cn";

// Barre d'actions fixée en bas (maquette D : « Relire la lettre », « Garder » avec « Plus tard » et « Écarter » en ronds) : un
// bouton principal large et jusqu'à deux actions secondaires en ronds avec leur libellé dessous. Elle se pose au-dessus de la
// barre d'onglets quand il y en a une, à droite du menu sur ordinateur, et garde la zone de sécurité du bas. Elle mesure sa
// hauteur réelle (libellé sur deux lignes, paysage) et la pose dans --barre-actions-h ; la page réserve cette place
// (--barre-actions-reserve, lue par le padding de main et par le message de retour).

type Secondaire = { icone: LucideIcon; label: string } & ({ href: string } | { onClick: () => void });

function ActionRonde(action: Secondaire) {
  const Icone = action.icone;
  const rond = <span className={rondClass({ variante: "flottant" })}><Icone aria-hidden /></span>;
  const classe = "flex w-[66px] shrink-0 flex-col items-center gap-1 text-second font-semibold text-encre-2 hover:text-encre";
  return "href" in action ? (
    <Link href={action.href} className={classe}>
      {rond}
      {action.label}
    </Link>
  ) : (
    <button type="button" onClick={action.onClick} className={classe}>
      {rond}
      {action.label}
    </button>
  );
}

export function BarreActions({
  principal,
  secondaires = [],
  className,
}: {
  /** Le bouton principal (un Bouton ou BoutonLien, large). */
  principal: React.ReactNode;
  /** Deux au plus, placés avant le principal (le pouce garde le principal sous la main). */
  secondaires?: readonly Secondaire[];
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const barre = ref.current;
    if (!barre) return;
    const racine = document.documentElement;
    // Hauteur sans la zone de sécurité du bas, déjà réservée à part (--zone-bas) : 12 px de marge haute + contenu + 12 px.
    const mesurer = () => {
      const bas = parseFloat(getComputedStyle(barre).paddingBottom) - 12;
      racine.style.setProperty("--barre-actions-h", `${Math.ceil(barre.offsetHeight - Math.max(0, bas))}px`);
    };
    mesurer();
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(barre);
    return () => {
      observateur.disconnect();
      racine.style.removeProperty("--barre-actions-h");
    };
  }, []);
  return (
    <div
      ref={ref}
      data-barre-actions
      className={cn(
        "fixed right-0 bottom-(--onglets-reserve) left-(--menu-largeur) z-20 flex items-center gap-2.5 bg-fond pt-3 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(12px+var(--zone-bas))] pl-[max(1rem,env(safe-area-inset-left))] lg:pr-7 lg:pl-7",
        className,
      )}
    >
      {secondaires.slice(0, 2).map((action) => (
        <ActionRonde key={action.label} {...action} />
      ))}
      <div className="flex min-w-0 flex-1 [&>*]:w-full">{principal}</div>
    </div>
  );
}
