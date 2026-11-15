import { ImageResponse } from "next/og";

// Petite icône des alertes (barre d'état d'Android) : seule la transparence compte, le système la teinte lui-même.
// Le dessin est le signe Erigo (Signe de src/brand/marque.tsx, repris à l'identique), en blanc sur fond transparent,
// avec une petite marge.
export const dynamic = "force-static";

const SIZE = 72;
const INK = "#FFFFFF";

export function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "transparent" }}>
        {/* Cadre élargi de 4 unités de chaque côté : environ 8 px de marge à 72 px, pour qu'un système qui arrondit ne rogne ni la barre ni la boucle. */}
        <svg width={SIZE} height={SIZE} viewBox="-4 -4 56 56" fill={INK}>
          <g transform="translate(-1.5 -1)">
            <path d="M36 25A14 14 0 1 0 32.4 34.37" fill="none" stroke={INK} strokeWidth={8.5} />
            <rect x={9} y={21} width={38} height={7} rx={1.5} />
          </g>
        </svg>
      </div>
    ),
    { width: SIZE, height: SIZE },
  );
}
