import { useId } from "react";
import { MATERIAL_PATTERNS, type Material } from "@/brand/material";
import { cn } from "./cn";

const SIZES = { 20: "size-5", 24: "size-6", 28: "size-7", 40: "size-10", 96: "size-24" } as const;

// Taille des lettres selon leur nombre, en unités du dessin de 40 × 40.
const LETTER_SIZES = [15, 15, 15, 13, 11];
// Largeur de la plaque des lettres : assez pour 4 lettres condensées, sans toucher les repères des angles.
const PLATE_WIDTHS = [20, 20, 24, 28, 32];
// Petit sceau (20 et 24 px, à 0,5 px par unité) : plaque pleine largeur et lettres plus grandes, sans repères d'angle,
// qui n'y seraient que du bruit ; les capitales y gardent 7 px au moins.
const SMALL_LETTER_SIZES = [22, 22, 22, 22, 18];

// Traits de coupe en L, 5 unités par branche, posés sur le retrait de la hachure.
const CUT_MARKS = "M3 8V3H8M32 3H37V8M37 32V37H32M8 37H3V32";

/**
 * Sceau de l'entreprise : carré à hachure de sa matière, repères de coupe aux angles et lettres sur une plaque. Toujours
 * carré (jamais rond, pour ne pas le confondre avec l'avatar d'un membre de l'équipe) et sans couleur. Décoratif à côté
 * du nom écrit ; seul (sans nom à côté), il porte label et devient une image nommée, avec une info-bulle.
 * Sous 48 px, hachure plus marquée (55 %, --sceau-hachure ; 35 % dans l'espace client, inchangé) ; à 20 et 24 px, petit sceau.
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
  size?: 20 | 24 | 28 | 40 | 96;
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
  const small = size <= 24;
  const plate = small ? { x: 2, y: 9, width: 36, height: 22, rx: 3 } : { x: 20 - PLATE_WIDTHS[count] / 2, y: 11, width: PLATE_WIDTHS[count], height: 18, rx: 3 };
  const hatchOpacity = size < 48 ? "var(--sceau-hachure, 0.55)" : "0.35";

  return (
    <svg
      viewBox="0 0 40 40"
      className={cn("shrink-0 text-fg-2", SIZES[size], className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {label && <title>{label}</title>}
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
        style={{ opacity: pattern ? hatchOpacity : 0.12 }}
      />
      {!small && <path d={CUT_MARKS} fill="none" strokeWidth="1.25" className="stroke-fg-2" />}
      <rect {...plate} className="fill-surface" />
      <text
        x="20"
        y="20"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={(small ? SMALL_LETTER_SIZES : LETTER_SIZES)[count]}
        fontWeight={600}
        className="fill-fg"
        // Petit sceau : lettres plus condensées, pour que trois capitales de 22 unités tiennent sur la plaque.
        style={{ fontFamily: "var(--font-instrument), ui-sans-serif, system-ui, sans-serif", fontStretch: small ? "75%" : "88%" }}
      >
        {text}
      </text>
    </svg>
  );
}
