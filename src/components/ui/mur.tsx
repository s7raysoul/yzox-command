import { MATERIAL_PATTERNS, type Material } from "@/brand/material";
import { gapSentence, isWallGap, rowSentence, type WallGap, type WallRow, type WallStone } from "@/stats/wall";
import { cn } from "./cn";
import { Montant } from "./montant";

// Hachures en masque (comme Matiere) : la pierre prend le vert du gagné (success), en clair comme dans la nuit.
const MASKS = Object.fromEntries(
  Object.entries(MATERIAL_PATTERNS).map(([material, shape]) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 8 8'>${shape}</svg>`;
    const style: React.CSSProperties = { maskImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, maskSize: "8px 8px", maskRepeat: "repeat" };
    return [material, style];
  }),
) as Record<Exclude<Material, "generique">, React.CSSProperties>;

/** Hachure d'une matière en masque, comme les pierres du mur (barre « Par entreprise » des Statistiques). */
export function materialMask(material: Exclude<Material, "generique">): React.CSSProperties {
  return MASKS[material];
}

// Libellé du mois à gauche, total à droite : mêmes colonnes pour toutes les rangées, les largeurs se comparent.
const ROW_GRID = "col-span-3 grid grid-cols-subgrid items-center";

/** Une pierre : hachure verte de la matière de l'entreprise ; signé en ligne, contour plein d'encre ; noté à la main, tireté. */
function Stone({ stone, highlight }: { stone: WallStone; highlight?: boolean }) {
  return (
    <span
      className={cn(
        "relative block h-7 min-w-1.5 overflow-hidden rounded-[2px] border-[1.5px] border-ink",
        stone.signed ? "border-solid" : "border-dashed",
        highlight && "ring-2 ring-ink ring-offset-2 ring-offset-surface",
      )}
      style={{ flexGrow: stone.amount, flexBasis: 0 }}
    >
      {stone.material === "generique" ? (
        <span className="absolute inset-0 bg-success opacity-20" />
      ) : (
        <span className="absolute inset-0 bg-success" style={MASKS[stone.material]} />
      )}
    </span>
  );
}

/** Les pierres d'un mois, sur une largeur rapportée au mois le plus lourd de l'année. */
function Stones({ row, ratio, highlight }: { row: WallRow; ratio: number; highlight?: string }) {
  return (
    <span className="flex min-w-1.5 gap-0.5" style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%` }}>
      {row.stones.map((stone) => (
        <Stone key={stone.key} stone={stone} highlight={stone.key === highlight} />
      ))}
    </span>
  );
}

function Gap({ gap }: { gap: WallGap }) {
  return (
    <div role="img" aria-label={gapSentence(gap)} className={ROW_GRID}>
      <span className="text-small text-muted">{gap.label}</span>
      {/* Un filet de 2 px par mois vide, au pas de 4 px : neuf mois font 36 px, pas un échafaudage vide. En line, jamais
          line-strong, qui devient l'encre en Soleil : l'absence y serait plus lourde que les gains. */}
      <span className="flex flex-col gap-0.5 py-px">
        {gap.months.map((month) => (
          <span key={month} className="block h-0.5 bg-line" />
        ))}
      </span>
      <span className="text-right text-small text-muted">Rien</span>
    </div>
  );
}

/**
 * Le mur de l'année : une assise par mois écoulé, de haut en bas (mois en cours en haut), une pierre par affaire gagnée,
 * large en proportion du HT ; les mois vides consécutifs en un bloc de filets. Les pierres ne sont pas des cibles (ni lien
 * ni bouton) : les gains se listent en liens sous le mur. Une image nommée par rangée, une par bloc vide.
 */
export function Mur({ rows, className }: { rows: (WallRow | WallGap)[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-[2.5rem_minmax(0,1fr)_auto] gap-x-3 gap-y-2", className)}>
      {rows.map((item) =>
        isWallGap(item) ? (
          <Gap key={`vide-${item.months.join("-")}`} gap={item} />
        ) : (
          <div key={item.month} role="img" aria-label={rowSentence(item)} className={ROW_GRID}>
            <span className="text-small text-muted">{item.label}</span>
            <Stones row={item} ratio={item.ratio} />
            <Montant value={item.total} tax="HT" size="l" round className="text-right text-fg" />
          </div>
        ),
      )}
    </div>
  );
}

/**
 * L'assise d'un mois seule (Chantier signé) : seulement à partir de 2 pierres (avec une seule, elle ne dirait rien de plus
 * que la phrase du mois) ; largeur rapportée au mois le plus lourd de l'année (yearMax), la pierre désignée cerclée d'encre.
 */
export function Assise({ row, highlight, yearMax, className }: { row: WallRow; highlight?: string; yearMax: number; className?: string }) {
  if (row.stones.length < 2) return null;
  const ratio = yearMax > 0 ? row.total / yearMax : row.ratio;
  return (
    <div role="img" aria-label={rowSentence(row)} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-1", className)}>
      <Stones row={row} ratio={ratio} highlight={highlight} />
      <Montant value={row.total} tax="HT" size="l" round className="text-right text-fg" />
    </div>
  );
}
