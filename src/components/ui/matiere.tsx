import { MATERIAL_PATTERNS, type Material } from "@/brand/material";
import { cn } from "./cn";

export { MATERIAL_LABELS, materialFor, type Material } from "@/brand/material";

const MASKS = Object.fromEntries(
  Object.entries(MATERIAL_PATTERNS).map(([material, shape]) => {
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
