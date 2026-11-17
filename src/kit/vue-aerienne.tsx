"use client";

import { useEffect, useRef, useState } from "react";
import { lieuValide, pixelMercator, TUILE, TUILES } from "@/places/tuiles";
import { cn } from "./cn";

// Vue aérienne v4 (page d'un chantier, « Le lieu ») : la photo de swisstopo autour du point publié, sous une croix de visée, et
// au besoin le contour de la parcelle posé dessus, au vert de l'action, au même zoom et au même centre. La photo se charge
// sur le gris des tuiles ; le contour, dessiné tout de suite, est déjà là. Si la photo ne vient pas, la vue le dit.
// L'ancienne SiteThumb reste pour la page du client, identique : cette pièce ne la remplace pas là-bas.

const COLONNES = 5;
const RANGEES = 3;
const CROIX = "M-11 0H-4M4 0H11M0-11V-4M0 4V11";

/** Contour à poser sur la photo : chemin en pixels de tuile, le point publié au centre du dessin (largeur/2, hauteur/2). */
export type Contour = { chemin: string; largeur: number; hauteur: number; /** Degrés, sens des aiguilles d'une montre (nordSuisse). */ rotation: number };

export function VueAerienne({
  lat,
  lon,
  zoom,
  description,
  contour,
  className,
}: {
  /** Coordonnées du point ; absentes ou hors du monde (lieuValide), la vue le dit au lieu de demander des tuiles fausses. */
  lat: number | null | undefined;
  lon: number | null | undefined;
  zoom: 16 | 17 | 18;
  /** Ce que lit le lecteur d'écran (« Vue aérienne autour du chantier à Bex, avec le contour de la parcelle 19 »). */
  description: string;
  contour?: Contour;
  /** Taille du cadre (largeur et hauteur ; au plus 1280 × 768). */
  className?: string;
}) {
  const centre = useRef<HTMLImageElement>(null);
  const [manque, setManque] = useState(false);

  // L'échec se lit sur l'événement d'erreur de la tuile du milieu (onError), jamais sur son état : une image en chargement
  // différé pas encore demandée (mise en page masquée, carte fermée) peut se dire « complete » sans largeur selon le
  // navigateur. Seul cas à rattraper : une tuile affichée, échouée avant que la page ne réponde (son onError est passé
  // avant React) ; une sonde redemande la même adresse et seule son erreur compte.
  useEffect(() => {
    const img = centre.current;
    if (!img || img.naturalWidth > 0 || img.getClientRects().length === 0) return;
    const sonde = new Image();
    sonde.onerror = () => setManque(true);
    sonde.src = img.src;
    return () => {
      sonde.onerror = null;
    };
  }, []);

  if (!lieuValide(lat, lon) || lat == null || lon == null) {
    return (
      <div role="img" aria-label="Pas de vue aérienne pour ce lieu" className={cn("grid place-items-center rounded-tuile bg-carte-2 px-4 text-center", className)}>
        <p aria-hidden className="text-second font-semibold text-encre-2">
          Pas de vue aérienne pour ce lieu
        </p>
      </div>
    );
  }

  const { x, y } = pixelMercator(lat, lon, zoom);
  const tuileX = Math.floor(x / TUILE);
  const tuileY = Math.floor(y / TUILE);
  // Position du point dans la grille, dont la tuile du milieu est la sienne ; arrondie pour garder les tuiles nettes.
  const grilleX = Math.round(Math.floor(COLONNES / 2) * TUILE + x - tuileX * TUILE);
  const grilleY = Math.round(Math.floor(RANGEES / 2) * TUILE + y - tuileY * TUILE);

  return (
    <div role="img" aria-label={description} className={cn("site-thumb @container relative overflow-hidden rounded-tuile bg-carte-2 select-none", className)}>
      {/* Cadre posé sur un demi-pixel : les bords lissés de deux tuiles voisines s'additionnent (plus-lighter, dans un groupe
          isolé) au lieu de laisser passer le fond en un trait sombre entre les rangées. */}
      {/* Photo absente : les tuiles cassées (bords, icône) s'effacent, le gris reste sous le contour et le message. */}
      <div className={cn("absolute isolate", manque && "invisible")} style={{ left: `calc(50% - ${grilleX}px)`, top: `calc(50% - ${grilleY}px)`, width: COLONNES * TUILE, height: RANGEES * TUILE }}>
        {Array.from({ length: COLONNES * RANGEES }, (_, i) => {
          const colonne = i % COLONNES;
          const rangee = Math.floor(i / COLONNES);
          const milieu = colonne === Math.floor(COLONNES / 2) && rangee === Math.floor(RANGEES / 2);
          return (
            // eslint-disable-next-line @next/next/no-img-element -- tuiles WMTS assemblées à la main, sans optimisation possible
            <img
              key={i}
              ref={milieu ? centre : undefined}
              onError={milieu ? () => setManque(true) : undefined}
              src={`${TUILES}/${zoom}/${tuileX + colonne - Math.floor(COLONNES / 2)}/${tuileY + rangee - Math.floor(RANGEES / 2)}.jpeg`}
              alt=""
              width={TUILE}
              height={TUILE}
              loading="lazy"
              decoding="async"
              draggable={false}
              // Colonnes extérieures inutiles sous 512 px de large : masquées, donc jamais chargées. Texte transparent : pas d'icône d'image cassée.
              className={cn("absolute size-64 max-w-none text-transparent mix-blend-plus-lighter", (colonne === 0 || colonne === COLONNES - 1) && "@max-[512px]:hidden")}
              style={{ left: colonne * TUILE, top: rangee * TUILE }}
            />
          );
        })}
      </div>
      {contour && (
        <svg
          width={contour.largeur}
          height={contour.hauteur}
          viewBox={`0 0 ${contour.largeur} ${contour.hauteur}`}
          fill="none"
          className="absolute max-w-none"
          style={{ left: `calc(50% - ${contour.largeur / 2}px)`, top: `calc(50% - ${contour.hauteur / 2}px)` }}
          aria-hidden
        >
          <g transform={`rotate(${contour.rotation.toFixed(3)} ${contour.largeur / 2} ${contour.hauteur / 2})`} fillRule="evenodd" strokeLinejoin="round">
            {/* Un liseré de la couleur de la carte sous le trait vert : le contour se lit sur les toits comme sur l'herbe. */}
            <path d={contour.chemin} className="fill-action/15 stroke-carte" strokeWidth={6} strokeOpacity={0.85} />
            <path d={contour.chemin} className="stroke-action" strokeWidth={2.5} />
          </g>
        </svg>
      )}
      <svg viewBox="-14 -14 28 28" fill="none" strokeLinecap="square" className="absolute top-1/2 left-1/2 size-7 -translate-x-1/2 -translate-y-1/2" aria-hidden>
        <path d={CROIX} strokeWidth={4} className="stroke-carte" />
        <path d={CROIX} strokeWidth={2} className="stroke-encre" />
      </svg>
      {manque && (
        <p className="absolute inset-x-3 bottom-3 rounded-full bg-carte px-3 py-1.5 text-center text-second font-semibold text-encre-2 shadow-carte">
          La photo aérienne n&apos;a pas pu s&apos;afficher
        </p>
      )}
    </div>
  );
}
