import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "./cn";

// Tuiles v4 (maquette D, ordinateur) et sous-titre de groupe.
// - Tuile : un chantier dans une colonne d'étape, gris sur la carte blanche, titre, ligne grise, pastille dessous, actions à
//   droite (ronds ✕ ✓ en variante « blanc »).
// - SousTitreGroupe : petit titre qui range les lignes d'une carte (« Fin d'enquête demain »).
// - Raccourci : tuile blanche sur deux lignes, à côté de « Faire le tour » (« Lettre à P18 », « 3 questions »).

export function Tuile({
  titre,
  sousTitre,
  pastille,
  actions,
  href,
  className,
}: {
  titre: React.ReactNode;
  sousTitre?: React.ReactNode;
  /** Pastille sous la ligne grise (« Fin d'enquête demain »). */
  pastille?: React.ReactNode;
  /** Ronds à droite, au-dessus du lien étendu. */
  actions?: React.ReactNode;
  href?: string;
  className?: string;
}) {
  const titreClass = "text-[15px] leading-snug font-bold text-encre";
  return (
    <div className={cn("relative flex items-center gap-2.5 rounded-tuile bg-carte-2 px-3 py-[11px]", href && "hover:brightness-[.98]", className)}>
      <div className="min-w-0 flex-1">
        {href ? (
          <Link href={href} className={cn(titreClass, "block after:absolute after:inset-0 after:rounded-tuile after:content-['']")}>
            {titre}
          </Link>
        ) : (
          <p className={titreClass}>{titre}</p>
        )}
        {sousTitre && <p className="mt-0.5 text-second leading-[1.35] text-encre-2">{sousTitre}</p>}
        {pastille && <div className="mt-1.5">{pastille}</div>}
      </div>
      {actions && <div className="relative z-10 flex shrink-0 gap-2 self-center">{actions}</div>}
    </div>
  );
}

export function SousTitreGroupe({ ton = "normal", className, children }: { ton?: "normal" | "presse"; className?: string; children: React.ReactNode }) {
  return <h3 className={cn("px-[18px] pt-1.5 pb-0.5 text-second font-bold", ton === "presse" ? "text-presse" : "text-encre-2", className)}>{children}</h3>;
}

type RaccourciProps = {
  icone: LucideIcon;
  titre: string;
  /** Seconde ligne, en orangé gras : ce qui attend (« 3 questions », « Pas envoyé »). */
  detail?: string;
  className?: string;
};

const RACCOURCI =
  "flex min-h-14 items-center gap-3 rounded-tuile bg-carte py-2 pr-[18px] pl-3.5 text-left text-[15px] leading-tight font-bold text-encre shadow-carte hover:bg-carte-2 [&>svg]:size-[22px] [&>svg]:shrink-0 [&>svg]:stroke-2 [&>svg]:text-encre-2";

function RaccourciContenu({ icone: Icone, titre, detail }: RaccourciProps) {
  return (
    <>
      <Icone aria-hidden />
      <span className="min-w-0">
        {titre}
        {detail && <span className="mt-0.5 block text-second font-bold text-presse">{detail}</span>}
      </span>
    </>
  );
}

export function Raccourci({ href, onClick, className, ...contenu }: RaccourciProps & ({ href: string; onClick?: never } | { onClick: () => void; href?: never })) {
  return href ? (
    <Link href={href} className={cn(RACCOURCI, className)}>
      <RaccourciContenu {...contenu} />
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cn(RACCOURCI, className)}>
      <RaccourciContenu {...contenu} />
    </button>
  );
}
