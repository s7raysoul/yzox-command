import { useId } from "react";
import { MATERIAL_PATTERNS } from "@/brand/material";
import { formatAmount } from "@/estimates/numbers";
import type { CoupeGeometry } from "@/quotes/coupe";
import { cn } from "./cn";
import { Montant } from "./montant";

// Largeur du bloc des couches ; colonne de la cote totale (planche) ; abscisse de la ligne des cotes et début des textes.
const BLOCK_WIDTH = { planche: 96, vignette: 72 } as const;
const DIMENSION_X = 5;
const LABEL_X = 16;

/** Montant d'une cote dans le dessin : deux décimales, colonne alignée (« CHF 11'328.00 »). */
function coteAmount(amount: number) {
  return `CHF ${formatAmount(amount)}`;
}

/**
 * La coupe d'un devis (côté équipe seulement) : ses couches de haut en bas dans l'ordre du devis, chacune hachurée de sa
 * matière et d'une épaisseur proportionnelle à son HT, les options non choisies et les postes à chiffrer en tireté, sans
 * épaisseur inventée ; une cote par couche à droite (en planche, son libellé sous le montant, sur une ou deux lignes, là où
 * la hauteur le permet) et, en planche, la cote totale verticale à gauche. Aucune couleur,
 * aucune animation ; la hauteur vient de la géométrie (coupeGeometry, calculée par la page pour chaque hauteur d'écran).
 * planche : une image nommée par la phrase de la géométrie ; vignette : décorative (dans le lien d'une carte), sans libellés
 * ni cote totale.
 */
export function Coupe({ geometry, variant, className }: { geometry: CoupeGeometry; variant: "planche" | "vignette"; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const planche = variant === "planche";
  const { height, layers } = geometry;
  const width = BLOCK_WIDTH[variant];

  // Motifs de hachure utilisés (matière et sens) : une seule définition chacun.
  const patterns = new Map<string, { material: keyof typeof MATERIAL_PATTERNS; mirrored: boolean }>();
  for (const layer of layers) {
    if (layer.state !== "compte" || layer.material === "generique") continue;
    patterns.set(`${layer.material}-${layer.hatch}`, { material: layer.material, mirrored: layer.hatch === "gauche" });
  }

  // Limites des couches pour la chaîne de cotes : au milieu de l'espace entre deux couches, aux bords en haut et en bas.
  const bounds = layers.map((layer, index) => (index === 0 ? layer.y : (layers[index - 1].y + layers[index - 1].h + layer.y) / 2));
  if (layers.length > 0) bounds.push(layers[layers.length - 1].y + layers[layers.length - 1].h);
  const amounts = layers.map((layer) => (layer.amount === null ? (planche ? "" : "À chiffrer") : coteAmount(layer.amount)));
  const amountWidth = `${Math.max(...amounts.map((text) => text.length), 1) + 0.5}ch`;
  // Planche : la cote avec son libellé (jusqu'à 3 lignes réservées) ; vignette : le montant seul, sur une ligne.
  const notes = layers.map((layer) => (planche ? layer.note : { y: layer.labelY, lines: 1 as const, leader: layer.leader }));

  return (
    <div
      className={cn("flex min-w-0 items-stretch gap-3", className)}
      style={{ height }}
      {...(planche ? { role: "img", "aria-label": geometry.sentence } : { "aria-hidden": true })}
    >
      {planche && (
        <div className="relative w-[34px] shrink-0">
          <svg className="absolute inset-0 size-full overflow-visible text-fg-2" aria-hidden>
            <line x1="30.5" y1="0" x2="30.5" y2={height} stroke="currentColor" strokeWidth="1" />
            {/* Traits d'extrémité obliques de 10 px. */}
            <line x1="27" y1="3.5" x2="34" y2="-3.5" stroke="currentColor" strokeWidth="1" />
            <line x1="27" y1={height + 3.5} x2="34" y2={height - 3.5} stroke="currentColor" strokeWidth="1" />
          </svg>
          <span className="absolute inset-y-0 left-0 flex w-[26px] items-center justify-center">
            <Montant value={geometry.total} tax="HT" size="l" className="rotate-180 text-fg [writing-mode:vertical-rl]" />
          </span>
        </div>
      )}

      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 text-fg-2" aria-hidden>
        {patterns.size > 0 && (
          <defs>
            {[...patterns].map(([key, { material, mirrored }]) => (
              <pattern
                key={key}
                id={`${id}-${key}`}
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform={mirrored ? "scale(-1 1)" : undefined}
              >
                <g fill="currentColor" dangerouslySetInnerHTML={{ __html: MATERIAL_PATTERNS[material].replace(/'black'/g, "'currentColor'") }} />
              </pattern>
            ))}
          </defs>
        )}
        {layers.map((layer) =>
          layer.state === "compte" ? (
            <g key={layer.key}>
              <rect x="0.5" y={layer.y + 0.5} width={width - 1} height={Math.max(0, layer.h - 1)} className="fill-surface stroke-fg" strokeWidth="1" />
              <rect
                x="1"
                y={layer.y + 1}
                width={width - 2}
                height={Math.max(0, layer.h - 2)}
                fill={layer.material === "generique" ? "currentColor" : `url(#${id}-${layer.material}-${layer.hatch})`}
                opacity={layer.material === "generique" ? 0.12 : 0.35}
              />
            </g>
          ) : (
            <rect
              key={layer.key}
              x="0.5"
              y={layer.y + 0.5}
              width={width - 1}
              height={Math.max(0, layer.h - 1)}
              fill="none"
              className="stroke-fg"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
          ),
        )}
      </svg>

      <div className="relative min-w-0 flex-1">
        <svg className="absolute inset-0 size-full overflow-visible text-fg-2" aria-hidden>
          {layers.length > 0 && <line x1={DIMENSION_X + 0.5} y1={bounds[0]} x2={DIMENSION_X + 0.5} y2={bounds[bounds.length - 1]} stroke="currentColor" strokeWidth="1" />}
          {bounds.map((y, index) => (
            <line key={index} x1="0" y1={Math.round(y) + 0.5} x2={DIMENSION_X * 2} y2={Math.round(y) + 0.5} stroke="currentColor" strokeWidth="1" />
          ))}
          {/* Trait de rappel : du milieu de la couche au texte décalé. */}
          {layers.map(
            (layer, index) =>
              notes[index].leader && (
                <line
                  key={layer.key}
                  x1={DIMENSION_X + 0.5}
                  y1={layer.y + layer.h / 2}
                  x2={LABEL_X - 3}
                  y2={notes[index].y}
                  stroke="currentColor"
                  strokeWidth="1"
                />
              ),
          )}
        </svg>
        {layers.map((layer, index) => {
          const { y, lines } = notes[index];
          // Libellé sous le montant, sur toute la largeur, dès que deux lignes lui sont réservées ; sinon coupé à côté du montant.
          const stacked = lines > 1;
          const labelLines = amounts[index] ? lines - 1 : Math.min(lines, 2);
          return (
            <div
              key={layer.key}
              className={cn("absolute right-0 flex min-w-0 text-small", stacked ? "flex-col" : "items-center gap-2")}
              style={{ top: y - 9, left: LABEL_X, height: lines * 18 }}
            >
              {/* Couche sans montant (« À chiffrer ») en planche : pas de colonne vide, le libellé prend toute la largeur. */}
              {amounts[index] && (
                <span
                  className={cn(
                    "h-[18px] shrink-0 text-right font-medium whitespace-nowrap tabular-nums",
                    layer.state === "compte" ? "text-fg" : "text-muted",
                  )}
                  style={{ width: amountWidth }}
                >
                  {amounts[index]}
                </span>
              )}
              {planche && (
                <span
                  title={layer.label}
                  className={cn("min-w-0 text-muted", !stacked || labelLines < 2 ? "truncate" : "line-clamp-2 break-words")}
                >
                  {layer.label}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
