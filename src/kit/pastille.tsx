import type { LucideIcon } from "lucide-react";
import { cn } from "./cn";

// Pastilles v4 : petites étiquettes qui ne se touchent pas (rien à cliquer). Une entreprise, un état (« Gardé »,
// « Destinataire ? »), ou ce qui presse (« Fin d'enquête demain », « 3 questions »). Les pastilles d'entreprise qui filtrent
// sont dans la coque (ChoixEntreprise), à 48 px.

export type TonPastille = "neutre" | "presse" | "action";

const TONS: Record<TonPastille, string> = {
  neutre: "bg-carte-2 text-encre-2",
  presse: "bg-presse-fond text-presse",
  action: "bg-action-douce text-action-texte",
};

/** État ou ce qui presse : 14 px gras sur un fond doux. */
export function Pastille({ ton = "neutre", icone: Icone, className, children }: { ton?: TonPastille; icone?: LucideIcon; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-second font-bold whitespace-nowrap", TONS[ton], className)}>
      {Icone && <Icone aria-hidden className="size-4 stroke-2" />}
      {children}
    </span>
  );
}

/** Entreprise concernée : icône du métier et nom court ; « mise en avant » quand c'est celle que l'on regarde. */
export function PastilleEntreprise({ nom, icone: Icone, enAvant = false, className }: { nom: string; icone?: LucideIcon; enAvant?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold whitespace-nowrap",
        enAvant ? "bg-action-douce text-action-texte" : "bg-carte-2 text-encre",
        className,
      )}
    >
      {Icone && <Icone aria-hidden className="size-[17px] stroke-2" />}
      {nom}
    </span>
  );
}
