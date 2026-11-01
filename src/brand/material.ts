import { ambianceFor, type Ambiance } from "@/quotes/ambiance";

// Matière du métier d'une entreprise (hachure de plan) : module pur, lu aussi par les tâches de fond qui n'importent aucun composant.

export type Material = "bois" | "conduite" | "panneau" | "carreau" | "enduit" | "generique";

export const MATERIAL_LABELS: Record<Material, string> = {
  bois: "Bois",
  conduite: "Conduites",
  panneau: "Panneau",
  carreau: "Carreau",
  enduit: "Enduit",
  generique: "Générique",
};

const MATERIAL_OF: Record<Ambiance, Material> = {
  charpente: "bois",
  sanitaire: "conduite",
  menuiserie: "panneau",
  carrelage: "carreau",
  peinture: "enduit",
  general: "generique",
};

/** Matière du métier principal de l'entreprise, d'après ses codes CFC (même règle que l'image d'ambiance du devis). */
export function materialFor(cfcCodes: readonly string[] | null | undefined): Material {
  return MATERIAL_OF[ambianceFor(cfcCodes ?? [])];
}

/**
 * Hachures de plan en tuiles de 8 × 8, tracées en noir (fragments SVG) : seule leur opacité compte, la couleur vient de
 * celui qui les affiche (masque de Matiere, motif du Sceau).
 */
export const MATERIAL_PATTERNS: Record<Exclude<Material, "generique">, string> = {
  // Hachure à 45°.
  bois: "<path d='M-1 9 9-1M-1 1 1-1M7 9 9 7' stroke='black' stroke-width='1.5'/>",
  // Deux tubes en coupe.
  conduite: "<g fill='none' stroke='black'><circle cx='2' cy='2' r='1.75'/><circle cx='6' cy='6' r='1.75'/></g>",
  // Panneau à fil : veines ondulées.
  panneau: "<path d='M0 2.5Q2 .5 4 2.5T8 2.5M0 6.5Q2 4.5 4 6.5T8 6.5' fill='none' stroke='black'/>",
  // Quadrillage, sur le demi-pixel pour rester net.
  carreau: "<path d='M0 .5H8M.5 0V8' stroke='black'/>",
  // Pointillé irrégulier, comme un grain d'enduit.
  enduit: "<circle cx='1.5' cy='1.5' r='.8'/><circle cx='5.5' cy='3' r='.8'/><circle cx='3' cy='6' r='.8'/>",
};
