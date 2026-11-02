import { useId } from "react";
import type { ParcelDrawing } from "@/places/parcel";
import { cn } from "./cn";

const CROSSHAIR = "M-11 0H-4M4 0H11M0-11V-4M0 4V11";
// Hachure légère à 45°, en tuiles de 6 px.
const HATCH = "M-1 7 7-1M-1 1 1-1M5 7 7 5";
// Texte d'une cote, sur un fond de la couleur du cadre : lisible même posé sur la hachure.
const labelClass = "absolute rounded-sm bg-surface px-0.5 text-small leading-4 whitespace-nowrap text-fg-2 tabular-nums";

/** Trait de cote : ligne de 1 px et traits d'extrémité obliques de 10 px. */
function Cote({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  return (
    <g stroke="currentColor" strokeWidth="1">
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <line x1={x1 - 3.5} y1={y1 + 3.5} x2={x1 + 3.5} y2={y1 - 3.5} />
      <line x1={x2 - 3.5} y1={y2 + 3.5} x2={x2 + 3.5} y2={y2 - 3.5} />
    </g>
  );
}

/**
 * La parcelle dessinée à l'encre (fiche du lieu), à côté de la vue aérienne et au même cadrage : contour (une enclave reste
 * vide), hachure légère, deux cotes d'encombrement hors du contour, croix de visée sur le point publié. Le dessin a une taille
 * fixe en pixels, centré dans le cadre (className donne la taille du cadre) : la croix tombe au même endroit que celle de
 * SiteThumb. Dessous, label (« Parcelle 952, Crissier, 962 m² ») ; spoken : la phrase lue, sinon label et l'encombrement.
 * cotes={false} : parcelle plus grande que le cadre (parcelCotes), sans cotes qui en sortiraient.
 */
export function Parcelle({
  drawing,
  label,
  spoken,
  cotes = true,
  className,
}: {
  drawing: ParcelDrawing;
  label: string;
  spoken?: string;
  cotes?: boolean;
  className?: string;
}) {
  const patternId = `parcelle-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [, , width, height] = drawing.viewBox.split(" ").map(Number);
  const { bottom, right } = drawing.cotes;
  return (
    <figure className="min-w-0">
      <div
        role="img"
        aria-label={spoken ?? `${label}, encombrement ${bottom.label} sur ${right.label}`}
        className={cn("relative overflow-hidden bg-surface select-none", className)}
      >
        <svg
          width={width}
          height={height}
          viewBox={drawing.viewBox}
          fill="none"
          className="absolute max-w-none text-fg-2"
          style={{ left: `calc(50% - ${width / 2}px)`, top: `calc(50% - ${height / 2}px)` }}
          aria-hidden
        >
          <defs>
            <pattern id={patternId} width="6" height="6" patternUnits="userSpaceOnUse">
              <path d={HATCH} stroke="currentColor" strokeWidth="1" />
            </pattern>
          </defs>
          <path d={drawing.path} fill={`url(#${patternId})`} fillRule="evenodd" opacity={0.2} />
          <path d={drawing.path} fillRule="evenodd" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="stroke-fg" />
          {cotes && (
            <>
              <Cote x1={bottom.x1} y1={bottom.y} x2={bottom.x2} y2={bottom.y} />
              <Cote x1={right.x} y1={right.y1} x2={right.x} y2={right.y2} />
            </>
          )}
          <g transform={`translate(${drawing.point.x} ${drawing.point.y})`} strokeLinecap="square">
            <path d={CROSSHAIR} strokeWidth={4} className="stroke-surface" />
            <path d={CROSSHAIR} strokeWidth={2} className="stroke-fg" />
          </g>
        </svg>
        {/* Textes des cotes en HTML, à leur place dans le dessin mais ramenés dans le cadre (et au-dessus de la mention) quand
            la parcelle touche le bord : au téléphone, un cadre de 163 px coupait « 37 m » ou le cachait sous la mention. */}
        {cotes && (
          <>
            <span
              className={labelClass}
              style={{
                left: `clamp(${bottom.label.length / 2 + 0.5}ch, calc(50% + ${(bottom.x1 + bottom.x2) / 2 - width / 2}px), calc(100% - ${bottom.label.length / 2 + 0.5}ch))`,
                top: `min(calc(50% + ${bottom.y + 2 - height / 2}px), calc(100% - 42px))`,
                translate: "-50% 0",
              }}
            >
              {bottom.label}
            </span>
            <span
              className={labelClass}
              style={{
                left: `min(calc(50% + ${right.x + 5 - width / 2}px), calc(100% - ${right.label.length + 0.5}ch))`,
                top: `clamp(4px, calc(50% + ${(right.y1 + right.y2) / 2 - height / 2}px), calc(100% - 42px))`,
                translate: "0 -50%",
              }}
            >
              {right.label}
            </span>
          </>
        )}
        <span className="absolute right-1.5 bottom-1.5 rounded-full bg-surface px-1.5 text-micro text-muted">© cantons, swisstopo</span>
      </div>
      <figcaption className="mt-1.5 text-small text-fg-2">{label}</figcaption>
    </figure>
  );
}
