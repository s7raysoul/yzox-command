import type { LucideIcon } from "lucide-react";
import { cn } from "./cn";

// État vide v4 : un rond gris avec l'icône de ce qui manque, une phrase en gras qui dit ce qui se passe, une phrase qui dit
// ce qui viendra ici ou quoi faire, et au besoin le geste (un Bouton passé en action). Jamais un écran blanc muet.

export function EtatVide({
  icone: Icone,
  titre,
  children,
  action,
  className,
}: {
  icone?: LucideIcon;
  titre: string;
  /** Ce qui arrivera ici, ou quoi faire. */
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("px-6 pt-6 pb-5 text-center", className)}>
      {Icone && (
        <span aria-hidden className="mx-auto mb-3 grid size-15 place-items-center rounded-full bg-carte-2 text-encre-2">
          <Icone className="size-[26px] stroke-2" />
        </span>
      )}
      <p className="mb-1.5 text-titre-carte font-bold text-encre">{titre}</p>
      {children && <p className="mx-auto mb-3.5 max-w-[34ch] text-courant text-encre-2">{children}</p>}
      {action}
    </div>
  );
}
