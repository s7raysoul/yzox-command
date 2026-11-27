import Link from "next/link";
import { cn } from "./cn";

// Filtres v4 : une rangée de pilules qui sont des liens (l'adresse garde le choix : le retour d'une fiche le retrouve). Celle
// qui est prise est pleine, à l'encre ; les autres ont un contour fin. 48 px de haut, chacune avec son nombre quand il aide à
// choisir. Même allure que le filtre de note de Nouveau (chantiers/en-tete-nouveau.tsx).

export function Filtres({
  label,
  defile = false,
  className,
  children,
}: {
  /** Nom lu de la rangée (« Payés ou proposés », « Fournisseur »). */
  label: string;
  /** Au téléphone, la rangée défile de côté au lieu de passer à la ligne (beaucoup de choix : les fournisseurs). */
  defile?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <nav aria-label={label} className={cn(defile ? "-mx-4 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:overflow-visible lg:px-0" : "", className)}>
      <ul className={cn("flex items-center gap-2", defile ? "w-max lg:w-auto lg:flex-wrap" : "flex-wrap")}>{children}</ul>
    </nav>
  );
}

export function FiltreLien({
  href,
  pris,
  compteur,
  labelLu,
  children,
}: {
  href: string;
  pris: boolean;
  compteur?: number;
  /** Nom lu complet quand le compteur seul ne dit pas ce qu'il compte (« Würth : 38 articles »). */
  labelLu?: string;
  children: React.ReactNode;
}) {
  return (
    <li className="shrink-0">
      <Link
        href={href}
        scroll={false}
        aria-current={pris ? "page" : undefined}
        aria-label={labelLu}
        className={cn(
          "inline-flex min-h-12 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold whitespace-nowrap",
          pris ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte",
        )}
      >
        {children}
        {compteur !== undefined && (
          <span aria-hidden={labelLu ? true : undefined} className={cn("font-bold tabular-nums", pris ? "text-fond" : "text-encre-2")}>
            {compteur}
          </span>
        )}
      </Link>
    </li>
  );
}

/**
 * Bascule v4 : deux ou trois vues d'une même liste (« Payés », « Proposés »), côte à côte dans une piste grise ; celle qui est
 * prise est posée en blanc. Ce n'est pas un filtre parmi d'autres : la liste change de nature. Des liens (l'adresse garde le
 * choix), 44 px de haut dans une piste de 52 px.
 */
export function Bascule({ label, choix, className }: { label: string; choix: { href: string; texte: string; pris: boolean }[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn("w-full max-w-[420px]", className)}>
      <ul className="grid auto-cols-fr grid-flow-col gap-1 rounded-full bg-carte-2 p-1">
        {choix.map((c) => (
          <li key={c.href} className="min-w-0">
            <Link
              href={c.href}
              scroll={false}
              aria-current={c.pris ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center justify-center rounded-full px-3 text-courant font-bold whitespace-nowrap transition-colors motion-reduce:transition-none",
                // Le soir, la carte n'a pas d'ombre : un filet dessine la vue prise sur la piste.
                c.pris ? "bg-carte text-encre shadow-carte outline-[1.5px] -outline-offset-[1.5px] outline-filet-fort" : "text-encre-2 hover:text-encre",
              )}
            >
              {c.texte}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
