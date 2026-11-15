import { ImageResponse } from "next/og";

// Petite icône des alertes (barre d'état d'Android) : seule la transparence compte, le système la teinte lui-même.
// Le dessin est le signe Erigo (src/brand/marque.tsx, repris à l'identique), en blanc sur fond transparent, à pleine taille.
export const dynamic = "force-static";

const SIZE = 72;
const INK = "#FFFFFF";

export function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "transparent" }}>
        <svg width={SIZE} height={SIZE} viewBox="0 0 48 48" fill={INK}>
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
