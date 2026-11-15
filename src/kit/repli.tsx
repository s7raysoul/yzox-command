import { ChevronDown } from "lucide-react";
import { cn } from "./cn";

// Carte repliable (lot 3, page d'un chantier) : ce qui sert moins souvent (détails de l'avis, le lieu, les notes) reste à portée
// sans allonger la page. Fermée, elle tient sur une ligne de 56 px : son titre, un nombre ou un mot à droite, une flèche.
// <details> natif : clavier, lecteur d'écran et recherche dans la page fonctionnent sans script.

export function Repli({
  titre,
  apercu,
  ouvert = false,
  id,
  className,
  children,
}: {
  titre: string;
  /** À droite du titre, fermé comme ouvert : un nombre (« 2 »), un mot (« Vaud »). */
  apercu?: React.ReactNode;
  ouvert?: boolean;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <details id={id} open={ouvert} className={cn("group/repli scroll-mt-20 rounded-carte bg-carte shadow-carte", className)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-carte px-[18px] py-3 text-titre-carte font-bold hover:bg-carte-2/60 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{titre}</span>
        {apercu !== undefined && apercu !== null && <span className="shrink-0 text-[15px] font-semibold text-encre-2">{apercu}</span>}
        <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2 transition-transform group-open/repli:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="pb-2">{children}</div>
    </details>
  );
}
