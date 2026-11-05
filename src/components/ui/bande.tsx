import type { Echeance } from "@/lib/temps";
import { cn } from "./cn";

export type BandeTon = "plein" | "fin" | "sorti" | "gagne" | "verifier" | "aucune";

// Rouge plein : aujourd'hui, trous ; trait d'encre : de 1 à 7 jours ; jaune biffé : sorti ; vert en double trait : gagné
// (jamais la forme du rouge plein, qu'un œil daltonien confond avec le vert) ; tireté : à vérifier.
const TONS: Record<Exclude<BandeTon, "aucune">, string> = {
  plein: "w-[5px] bg-signal",
  fin: "w-[2px] bg-ink",
  sorti: "w-[5px] biffure",
  gagne: "w-[5px] border-x-2 border-success",
  verifier: "w-0 border-l-2 border-dashed border-accent",
};

/**
 * Bande de 5 px au bord gauche d'une ligne ; la ligne est `relative` et garde son retrait gauche (px-5). Décorative : le mot
 * dit le sens. Dans une liste arrondie, l'arrondi des lignes extrêmes vient de l'overflow-hidden du panneau, pas de la bande.
 */
export function Bande({ ton, className }: { ton: BandeTon; className?: string }) {
  if (ton === "aucune") return null;
  return <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 left-0", TONS[ton], className)} />;
}

/** Échelle du temps vers la bande : jour → plein, semaine → fin, passe → sorti, loin et aucune → aucune. */
export function bandeDe(e: Echeance): BandeTon {
  if (e === "jour") return "plein";
  if (e === "semaine") return "fin";
  if (e === "passe") return "sorti";
  return "aucune";
}
