import { MapPinOff } from "lucide-react";
import { cn } from "./cn";

// Orthophoto SWISSIMAGE de swisstopo en projection web (WMTS, comme le fond de /carte) : utilisation libre avec la mention « © swisstopo ».
const TILES = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857";
const TILE = 256;
const COLUMNS = 5;
const ROWS = 3;

/** Position en pixels globaux Web Mercator (EPSG:3857) : le monde mesure 256 × 2^zoom pixels de côté. */
function mercatorPixel(lat: number, lon: number, zoom: number) {
  const world = TILE * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * world, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world };
}

const CROSSHAIR = "M-11 0H-4M4 0H11M0-11V-4M0 4V11";

/**
 * Vue aérienne autour du chantier : grille de 5 × 3 tuiles de 256 px, le chantier au centre du cadre, sous une croix de visée.
 * Image réelle, sans voile ; dans la nuit de la coque, atténuée par globals.css (.site-thumb img), entière en Soleil et dans
 * l'espace client. La hauteur se donne par className (au plus 512 px).
 * zoom : 17 (Tri, environ 0,8 m par pixel), 18 pour la parcelle d'un chantier signé ou d'un devis (deux fois plus près) ;
 * sur la fiche du lieu, 17 ou 16 quand la parcelle ne tient pas dans le cadre au zoom 18 (parcelZoom).
 * Sans coordonnées (appels d'offres simap) : plaque neutre avec la commune.
 */
export function SiteThumb({
  lat,
  lon,
  label,
  zoom = 17,
  className,
}: {
  lat: number | null | undefined;
  lon: number | null | undefined;
  label: string | null | undefined;
  zoom?: 16 | 17 | 18;
  className?: string;
}) {
  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85) {
    return (
      <div className={cn("site-thumb flex flex-col items-center justify-center gap-1.5 bg-surface-2 px-4 text-center text-small text-muted", className)}>
        <MapPinOff className="size-5" aria-hidden />
        <span>{label || "Lieu non publié"}</span>
      </div>
    );
  }

  const { x, y } = mercatorPixel(lat, lon, zoom);
  const tileX = Math.floor(x / TILE);
  const tileY = Math.floor(y / TILE);
  // Position du chantier dans la grille, dont la tuile du milieu est la sienne ; arrondie pour garder les tuiles nettes.
  const gridX = Math.round(Math.floor(COLUMNS / 2) * TILE + x - tileX * TILE);
  const gridY = Math.round(Math.floor(ROWS / 2) * TILE + y - tileY * TILE);
  const tiles = Array.from({ length: COLUMNS * ROWS }, (_, index) => ({ column: index % COLUMNS, row: Math.floor(index / COLUMNS) }));

  return (
    <div
      role="img"
      aria-label={label ? `Vue aérienne autour du chantier, ${label}` : "Vue aérienne autour du chantier"}
      className={cn("site-thumb @container relative overflow-hidden bg-surface-2 select-none", className)}
    >
      {/* Cadre posé sur un demi-pixel : les bords lissés de deux tuiles voisines s'additionnent (plus-lighter, dans un groupe isolé)
          au lieu de laisser passer le fond en un trait sombre entre les rangées. */}
      <div className="absolute isolate" style={{ left: `calc(50% - ${gridX}px)`, top: `calc(50% - ${gridY}px)`, width: COLUMNS * TILE, height: ROWS * TILE }}>
        {tiles.map(({ column, row }) => (
          // eslint-disable-next-line @next/next/no-img-element -- tuiles WMTS assemblées à la main, sans optimisation possible
          <img
            key={`${column}-${row}`}
            src={`${TILES}/${zoom}/${tileX + column - Math.floor(COLUMNS / 2)}/${tileY + row - Math.floor(ROWS / 2)}.jpeg`}
            alt=""
            width={TILE}
            height={TILE}
            loading="lazy"
            decoding="async"
            draggable={false}
            // Colonnes extérieures inutiles sous 512 px de large (téléphone) : masquées, donc jamais chargées. Texte transparent : pas d'icône d'image cassée.
            className={cn("absolute size-64 max-w-none text-transparent mix-blend-plus-lighter", (column === 0 || column === COLUMNS - 1) && "@max-[512px]:hidden")}
            style={{ left: column * TILE, top: row * TILE }}
          />
        ))}
      </div>
      <svg viewBox="-14 -14 28 28" fill="none" strokeLinecap="square" className="absolute top-1/2 left-1/2 size-7 -translate-x-1/2 -translate-y-1/2" aria-hidden>
        <path d={CROSSHAIR} strokeWidth={4} className="stroke-surface" />
        <path d={CROSSHAIR} strokeWidth={2} className="stroke-fg" />
      </svg>
      <span className="absolute right-1.5 bottom-1.5 rounded-full bg-surface px-1.5 text-micro text-muted">© swisstopo</span>
    </div>
  );
}
