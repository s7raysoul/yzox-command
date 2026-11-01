import { useId } from "react";
import { MATERIAL_PATTERNS, type Material } from "@/brand/material";
import { cn } from "./cn";

const SIZES = { 28: "size-7", 40: "size-10", 96: "size-24" } as const;

// Taille des lettres selon leur nombre, en unités du dessin de 40 × 40.
const LETTER_SIZES = [15, 15, 15, 13, 11];
// Largeur de la plaque des lettres : assez pour 4 lettres condensées, sans toucher les repères des angles.
const PLATE_WIDTHS = [20, 20, 24, 28, 32];

// Traits de coupe en L, 5 unités par branche, posés sur le retrait de la hachure.
const CUT_MARKS = "M3 8V3H8M32 3H37V8M37 32V37H32M8 37H3V32";

/**
 * Sceau de l'entreprise : carré à hachure de sa matière, repères de coupe aux angles et lettres sur une plaque. Toujours
 * carré (jamais rond, pour ne pas le confondre avec l'avatar d'un membre de l'équipe) et sans couleur. Décoratif à côté
 * du nom ; avec label, il est lu comme une image.
 */
export function Sceau({
  letters,
  material,
  size = 40,
  label,
  className,
}: {
  letters: string;
  material: Material;
  size?: 28 | 40 | 96;
  label?: string;
  className?: string;
}) {
  const id = useId();
  const patternId = `sceau-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const text = letters.slice(0, 4);
  const count = Math.max(1, text.length);
  // Hachure tracée en noir dans material.ts : ici en currentColor (fg-2, posé sur le dessin : un motif prend la couleur de
  // l'endroit où il est défini), pour suivre le mode sombre.
  const pattern = material === "generique" ? null : MATERIAL_PATTERNS[material].replace(/'black'/g, "'currentColor'");
  const plateWidth = PLATE_WIDTHS[count];

  return (
    <svg
      viewBox="0 0 40 40"
      className={cn("shrink-0 text-fg-2", SIZES[size], className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {pattern && (
        <defs>
          <pattern id={patternId} width="8" height="8" patternUnits="userSpaceOnUse">
            <g fill="currentColor" dangerouslySetInnerHTML={{ __html: pattern }} />
          </pattern>
        </defs>
      )}
      <rect x="0.5" y="0.5" width="39" height="39" rx="8" className="fill-surface stroke-line-strong" strokeWidth="1" />
      <rect
        x="3"
        y="3"
        width="34"
        height="34"
        rx="5"
        fill={pattern ? `url(#${patternId})` : "currentColor"}
        opacity={pattern ? 0.35 : 0.12}
      />
      <path d={CUT_MARKS} fill="none" strokeWidth="1.25" className="stroke-fg-2" />
      <rect x={20 - plateWidth / 2} y="11" width={plateWidth} height="18" rx="3" className="fill-surface" />
      <text
        x="20"
        y="20"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={LETTER_SIZES[count]}
        fontWeight={600}
        className="fill-fg"
        style={{ fontFamily: "var(--font-instrument), ui-sans-serif, system-ui, sans-serif", fontStretch: "88%" }}
      >
        {text}
      </text>
    </svg>
  );
}
