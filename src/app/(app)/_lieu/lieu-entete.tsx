import { formatCount } from "@/estimates/numbers";
import { VueAerienne } from "@/kit/vue-aerienne";
import type { ParcelFacts } from "@/places/facts";
import { metersPerPixel, parcelDrawing, parcelZoom } from "@/places/parcel";
import { nordSuisse } from "@/places/tuiles";

// En-tête du lieu sur la page d'un chantier (carte « Le lieu »), au kit v4 : une seule grande vue aérienne, le contour de la
// parcelle posé dessus au vert de l'action, et dessous, en mots, le numéro, la commune, la surface et l'encombrement. Rien
// d'inventé : sans parcelle connue, la photo seule ; pendant sa lecture, la vue le dit.

type Point = { east: number; north: number };
type Geo = { lat: number; lon: number };
type Cadre = { width: number; height: number };

// Plus petit cadre de chaque mise en page (le zoom se choisit sur lui : la parcelle doit y tenir). Au téléphone, la colonne
// de la carte à 360 px de large (300 px) en 4/3 ; dès 640 px, 580 px de large (la colonne s'élargit jusqu'à 700) sur 360.
const MISES_EN_PAGE = {
  telephone: { cadre: { width: 300, height: 225 }, classe: "aspect-[4/3] w-full sm:hidden" },
  large: { cadre: { width: 580, height: 360 }, classe: "h-90 w-full max-sm:hidden" },
} satisfies Record<string, { cadre: Cadre; classe: string }>;

// Taille du dessin, centré sur le point comme la grille des tuiles (5 × 3 tuiles de 256 px) : il couvre tout cadre.
const DESSIN = { width: 1280, height: 768 };

/** Les mots sous la photo. */
function Legende({ titre, lignes, mention, pastille }: { titre?: string; lignes: string[]; mention: string; pastille?: boolean }) {
  return (
    <div className="mt-2.5">
      {titre && (
        <p className="flex items-center gap-2 text-courant font-bold text-encre">
          {/* Le petit carré reprend le contour de la photo : on sait tout de suite ce que le trait vert entoure. */}
          {pastille && <span aria-hidden className="size-3.5 shrink-0 rounded-[4px] border-2 border-action bg-action/15" />}
          {titre}
        </p>
      )}
      {lignes.map((l) => (
        <p key={l} className="text-second text-encre-2">
          {l}
        </p>
      ))}
      <p className="mt-1 text-second text-encre-3">{mention}</p>
    </div>
  );
}

/**
 * Vue aérienne et parcelle d'un chantier qui a des coordonnées. Parcelle connue : son contour sur la photo (zoom 18, sinon
 * 17 puis 16 si elle ne tient pas dans le cadre de la mise en page), et en légende numéro, commune, surface, encombrement.
 * Lecture à venir : la photo et « Recherche de la parcelle… », sur la même hauteur de légende (rien ne saute quand elle
 * arrive). Sinon (rien au point, service injoignable) : la photo seule. Chaque mise en page a sa photo, l'autre est sous
 * display:none : ses tuiles, en chargement différé, ne partent pas.
 */
export function LieuEntete({
  geo,
  point,
  commune,
  parcel,
  pending,
  className,
}: {
  geo: Geo;
  point: Point;
  commune: string | null;
  parcel: ParcelFacts | null;
  /** Lecture du lieu à venir (planifiée à ce rendu ou encore en cours), parcelle pas encore connue. */
  pending: boolean;
  className?: string;
}) {
  const ou = commune ? ` à ${commune}` : "";

  // Les anneaux qu'on peut dessiner (trois points au moins). L'encombrement et la surface ne dépendent pas du zoom : lus une
  // fois sur un dessin quelconque. Sans anneau utilisable ou sans surface, la parcelle compte pour « rien de lu » : la photo
  // seule, jamais « 0 m², environ 0 m sur 0 m ».
  const anneaux = parcel ? parcel.rings.filter((r) => r.length >= 3) : [];
  const mesure = anneaux.length > 0 ? parcelDrawing(anneaux, { ...DESSIN, center: point, metersPerUnit: metersPerPixel(18, geo.lat) }) : null;

  if (parcel && mesure && mesure.area_m2 > 0) {
    const rotation = nordSuisse(point);
    const surface = `${formatCount(mesure.area_m2)} m²`;
    // La surface seule (contrôle d'ensemble, G11) : « 39 m sur 34 m » étaient les côtés du rectangle qui entoure la parcelle,
    // pas les siens (39 × 34 ne fait pas 437 m²) ; le contour sur la photo montre la forme.
    const lignes = [`${surface} de terrain`];
    if (parcel.point === "batiment") lignes.push("Parcelle du bâtiment le plus proche du point publié");
    const description = `Vue aérienne autour du chantier${ou}, avec le contour de la parcelle ${parcel.number}`;
    return (
      <div className={className}>
        {Object.values(MISES_EN_PAGE).map(({ cadre, classe }) => {
          const zoom = parcelZoom(anneaux, cadre, point);
          const dessin = parcelDrawing(anneaux, { ...DESSIN, center: point, metersPerUnit: metersPerPixel(zoom, geo.lat) });
          return (
            <VueAerienne
              key={classe}
              lat={geo.lat}
              lon={geo.lon}
              zoom={zoom}
              description={description}
              contour={{ chemin: dessin.path, largeur: DESSIN.width, hauteur: DESSIN.height, rotation }}
              className={classe}
            />
          );
        })}
        <Legende pastille titre={`Parcelle ${parcel.number}${commune ? `, ${commune}` : ""}`} lignes={lignes} mention="Photo © swisstopo, parcelle © cantons" />
      </div>
    );
  }

  const photos = Object.values(MISES_EN_PAGE).map(({ classe }) => (
    <VueAerienne key={classe} lat={geo.lat} lon={geo.lon} zoom={18} description={`Vue aérienne autour du chantier${ou}`} className={classe} />
  ));

  if (pending) {
    return (
      <div className={className}>
        {photos}
        <Legende titre="Recherche de la parcelle…" lignes={["Son contour s'ajoute dès qu'il est lu."]} mention="Photo © swisstopo" />
      </div>
    );
  }

  return (
    <div className={className}>
      {photos}
      <Legende lignes={[]} mention="Photo © swisstopo" />
    </div>
  );
}
