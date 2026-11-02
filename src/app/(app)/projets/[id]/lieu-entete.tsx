import { cn } from "@/components/ui/cn";
import { Parcelle } from "@/components/ui/parcelle";
import { SiteThumb } from "@/components/ui/site-thumb";
import { formatCount } from "@/estimates/numbers";
import type { ParcelFacts } from "@/places/facts";
import { metersPerPixel, parcelCotes, parcelDrawing, parcelZoom } from "@/places/parcel";

type Frame = { width: number; height: number };

// Plus petits cadres de chaque mise en page (le zoom se choisit sur le plus petit, où la parcelle doit tenir) : au téléphone,
// deux carrés côte à côte à 375 px (375 − 2 × 20 de marges − 8 d'écart, en deux) ; dès 1024 px, la moitié de la colonne à
// côté de la barre latérale (1024 − 248 − 2 × 40 − 16, en deux) sur 320 px de haut.
const PHONE_FRAME: Frame = { width: 163, height: 163 };
const DESKTOP_FRAME: Frame = { width: 340, height: 320 };
// Taille fixe du dessin, centré dans le cadre comme les tuiles : plus grande que le plus grand cadre (487 px de côté sous
// 1024 px, 592 × 320 au-delà), le cadrage ne dépend pas de la largeur.
const DRAWING = { width: 640, height: 512 };

const frameClass = "aspect-square rounded-panel border border-line lg:aspect-auto lg:h-80";

type Point = { east: number; north: number };
type Geo = { lat: number; lon: number };

type Zoom = 16 | 17 | 18;

/**
 * Vue aérienne et parcelle dessinée au même zoom, même centre et même échelle : la croix de visée tombe au même endroit.
 * cotes : la parcelle tient dans le cadre (parcelCotes) ; sinon le dessin est sans cotes, la légende garde la surface.
 */
function Pair({
  parcel,
  point,
  geo,
  commune,
  zoom,
  cotes,
  className,
}: {
  parcel: ParcelFacts;
  point: Point;
  geo: Geo;
  commune: string | null;
  zoom: Zoom;
  cotes: boolean;
  className?: string;
}) {
  const drawing = parcelDrawing(parcel.rings, { ...DRAWING, center: point, metersPerUnit: metersPerPixel(zoom, geo.lat) });
  const area = `${formatCount(drawing.area_m2)}\u00a0m²`;
  const nearest = parcel.point === "batiment" ? " (bâtiment le plus proche du point publié)" : "";
  const label = `${[`Parcelle ${parcel.number}`, commune, area].filter(Boolean).join(", ")}${nearest}`;
  const spoken = `Parcelle ${parcel.number}${commune ? ` à ${commune}` : ""}, ${area}, encombrement ${drawing.cotes.bottom.label} sur ${drawing.cotes.right.label}${nearest}`;
  return (
    <div className={cn("grid grid-cols-2 gap-2 lg:gap-4", className)}>
      <SiteThumb lat={geo.lat} lon={geo.lon} label={commune} zoom={zoom} className={cn(frameClass, "self-start")} />
      {/* Au téléphone, la légende (figcaption de Parcelle) tient souvent sur deux lignes dans un cadre de 163 à 171 px : elle
          et la réservation de la première visite gardent deux lignes, rien ne bouge quand le dessin arrive. */}
      <div className="min-w-0 max-lg:[&_figcaption]:min-h-9">
        <Parcelle drawing={drawing} label={label} spoken={spoken} cotes={cotes} className={frameClass} />
      </div>
    </div>
  );
}

// Chaque mise en page a ses images : au téléphone, sous « Pour vos entreprises » (l'action de la fiche reste dans le premier
// écran) ; dès 1024 px, dans l'en-tête, entre le retour et le titre.
const LAYOUTS = {
  phone: { frame: PHONE_FRAME, className: "lg:hidden" },
  desktop: { frame: DESKTOP_FRAME, className: "max-lg:hidden" },
} as const;

/**
 * Images de la fiche du lieu (projet avec coordonnées), pour une mise en page (layout) : parcelle connue, la vue aérienne
 * et la parcelle dessinée côte à côte (zoom 18, sinon 17 puis 16 si elle ne tient pas dans le cadre de cette mise en page,
 * sans cotes si elle ne tient même pas au zoom 16) ; lecture à venir, le même format réservé ; sinon (rien au point, service
 * injoignable), la vue aérienne seule, en grand. Les images de l'autre mise en page sont sous display:none : leurs tuiles,
 * en chargement différé, ne partent pas.
 */
export function LieuEntete({
  geo,
  point,
  commune,
  parcel,
  pending,
  layout,
}: {
  geo: Geo;
  point: Point;
  commune: string | null;
  parcel: ParcelFacts | null;
  /** Lecture du lieu à venir (planifiée à ce rendu ou encore en cours), parcelle pas encore connue. */
  pending: boolean;
  /** « phone » : affichées sous 1024 px seulement ; « desktop » : dès 1024 px. */
  layout: keyof typeof LAYOUTS;
}) {
  const { frame, className } = LAYOUTS[layout];

  if (parcel) {
    const zoom = parcelZoom(parcel.rings, frame, point);
    const cotes = parcelCotes(parcel.rings, frame, point, zoom);
    return <Pair parcel={parcel} point={point} geo={geo} commune={commune} zoom={zoom} cotes={cotes} className={className} />;
  }

  if (pending) {
    return (
      <div className={cn("grid grid-cols-2 gap-2 lg:gap-4", className)}>
        <SiteThumb lat={geo.lat} lon={geo.lon} label={commune} zoom={18} className={cn(frameClass, "self-start")} />
        <div className="min-w-0">
          <div className={cn(frameClass, "flex items-center justify-center bg-surface px-3 text-center text-small text-muted")}>Parcelle{"\u00a0"}: lecture en cours</div>
          {/* Place de la légende du dessin (deux lignes au téléphone) : rien ne bouge quand il arrive. */}
          <p className="mt-1.5 text-small max-lg:min-h-9" aria-hidden>
            {"\u00a0"}
          </p>
        </div>
      </div>
    );
  }

  return (
    <SiteThumb lat={geo.lat} lon={geo.lon} label={commune} zoom={18} className={cn("h-[220px] rounded-panel border border-line lg:h-[360px]", className)} />
  );
}
