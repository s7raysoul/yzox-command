import { ambianceFor, type Ambiance } from "@/quotes/ambiance";
import { cn } from "./cn";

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

// Hachures de plan en tuiles de 8 × 8 px, tracées en noir : seule leur opacité compte, la couleur vient du texte (mask-image).
const PATTERNS: Record<Exclude<Material, "generique">, string> = {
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

const MASKS = Object.fromEntries(
  Object.entries(PATTERNS).map(([material, shape]) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 8 8'>${shape}</svg>`;
    const style: React.CSSProperties = {
      maskImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
      maskSize: "8px 8px",
      maskPosition: "center",
      maskRepeat: "repeat",
    };
    return [material, style];
  }),
) as Record<Exclude<Material, "generique">, React.CSSProperties>;

const SIZES = { 16: "size-4", 20: "size-5" } as const;

/**
 * Pastille de matière (hachure de plan) qui distingue les entreprises d'un coup d'œil ; décorative, car le nom de l'entreprise
 * est toujours écrit à côté. « Générique » : un plein léger, sans hachure.
 */
export function Matiere({ kind, size = 16, className }: { kind: Material; size?: 16 | 20; className?: string }) {
  return (
    <span className={cn("inline-block shrink-0 overflow-hidden rounded-full border border-line-strong text-fg-2", SIZES[size], className)} aria-hidden>
      {kind === "generique" ? (
        <span className="block size-full bg-current opacity-30" />
      ) : (
        <span className="block size-full bg-current" style={MASKS[kind]} />
      )}
    </span>
  );
}
