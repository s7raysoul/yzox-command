import { ImageResponse } from "next/og";

// Petite icône des alertes (barre d'état d'Android) : seule la transparence compte, le système la teinte lui-même.
// Le dessin est la cote des plans : un trait, deux traits obliques aux extrémités et un rond plein au milieu.
export const dynamic = "force-static";

const SIZE = 72;
const INK = "#FFFFFF";

export function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "transparent" }}>
        <svg width={SIZE} height={SIZE} viewBox="0 0 72 72" fill="none">
          <path d="M12 36H60" stroke={INK} strokeWidth={5} strokeLinecap="round" />
          <path d="M6 44L18 28M54 44L66 28" stroke={INK} strokeWidth={5} strokeLinecap="round" />
          <circle cx={36} cy={36} r={9} fill={INK} />
        </svg>
      </div>
    ),
    { width: SIZE, height: SIZE },
  );
}
