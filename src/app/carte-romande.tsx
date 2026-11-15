import { cn } from "@/components/ui/cn";

// Carte nationale grise de swisstopo (WMTS, projection web), le fond de /carte : utilisation libre avec la mention « © swisstopo ».
const TILES = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-grau/default/current/3857/9";
// Suisse romande (45,8 à 47,4° N, 5,9 à 7,6° E) au zoom 9 : 3 colonnes sur 4 rangées de tuiles de 256 px.
const COLUMNS = [264, 265, 266];
const ROWS = [179, 180, 181, 182];

/**
 * Carte grise de la Suisse romande, colonne de gauche de la connexion (ordinateur) : 12 tuiles qui couvrent le cadre comme
 * une image en object-cover, centrées sur la Suisse romande, sans voile ni texte posé dessus ; inversée en mode sombre comme
 * la Carte. Images en chargement différé : masquée au téléphone, elle n'est jamais chargée. La taille se donne par className.
 * Repère complémentaire nommé : un lecteur d'écran qui parcourt la page par repères y trouve la mention « © swisstopo ».
 */
export function CarteRomande({ className }: { className?: string }) {
  return (
    <aside
      aria-label="Carte de la Suisse romande"
      className={cn("relative overflow-hidden bg-surface-2 select-none [container-type:size]", className)}
    >
      {/* Bloc de 3 × 4 tuiles (proportions 3/4) qui couvre le cadre : sa largeur est la plus grande de celle du cadre et des
          trois quarts de sa hauteur. Les bords lissés de deux tuiles voisines s'additionnent (plus-lighter, dans un groupe
          isolé), comme dans SiteThumb, au lieu de laisser passer le fond en un trait entre les rangées. */}
      <div
        aria-hidden
        className="absolute top-1/2 left-1/2 isolate grid aspect-[3/4] w-[max(100cqw,75cqh)] -translate-x-1/2 -translate-y-1/2 grid-cols-3 grid-rows-4 dark:[filter:invert(1)_brightness(0.85)_contrast(0.9)]"
      >
        {ROWS.flatMap((row) =>
          COLUMNS.map((column) => (
            // eslint-disable-next-line @next/next/no-img-element -- tuiles WMTS assemblées à la main, sans optimisation possible
            <img
              key={`${column}-${row}`}
              src={`${TILES}/${column}/${row}.jpeg`}
              alt=""
              width={256}
              height={256}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="size-full max-w-none text-transparent mix-blend-plus-lighter"
            />
          )),
        )}
      </div>
      {/* Mention imposée par swisstopo : 14 px, encre sur une plaque pleine (contraste AA dans les deux modes). */}
      <span className="absolute right-2 bottom-2 rounded-[8px] bg-carte px-2 py-0.5 text-second text-encre-2">© swisstopo</span>
    </aside>
  );
}
