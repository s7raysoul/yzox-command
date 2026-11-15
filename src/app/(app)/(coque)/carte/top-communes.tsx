import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { communePlace, type AreaMark } from "@/map/territory";

// Hachure à 45°, fg-2 à 35 % : la barre se lit comme une matière posée, pas comme une jauge colorée.
const HATCH = "repeating-linear-gradient(-45deg, color-mix(in srgb, var(--fg-2) 35%, transparent) 0 1px, transparent 1px 4px)";

/** Liste de Projets d'une commune : son canton (deux communes du même nom ne se mêlent pas) et le type de la carte, pour que
 *  la liste compte les mêmes pertinents que la ligne. L'entreprise est celle de l'appareil, sauf lien de la carte (lien :
 *  son entreprise, ou « toutes » autour d'un chantier). */
function communeHref(mark: AreaMark, filters: { lien?: string; type?: string }) {
  const params = new URLSearchParams({ vue: "pertinents" });
  if (filters.lien) params.set("entreprise", filters.lien);
  if (filters.type) params.set("type", filters.type);
  params.set("canton", mark.key.split(":")[0]);
  params.set("commune", mark.label);
  return `/projets?${params.toString()}`;
}

/**
 * « Communes les plus actives » (ordinateur, à droite de la carte) : nom et canton, nombre de pertinents et une barre hachurée
 * en proportion de la première ; chaque ligne ouvre la liste de Projets de cette commune, avec les filtres de la carte.
 */
export function TopCommunes({
  communes,
  days,
  filters,
  className,
}: {
  communes: AreaMark[];
  days: number;
  filters: { lien?: string; type?: string };
  className?: string;
}) {
  if (communes.length === 0) return null;
  const max = communes[0].relevant;
  return (
    <Panel title="Communes les plus actives" description={`Projets pertinents publiés depuis ${days} jours.`} flush className={className}>
      <ol className="px-2">
        {communes.map((c) => {
          const canton = c.key.split(":")[0];
          return (
            <li key={c.key}>
              <Link
                href={communeHref(c, filters)}
                className="block rounded-row px-3 py-2.5 transition-colors hover:bg-surface-2 lg:px-4"
              >
                <span className="flex min-w-0 items-baseline justify-between gap-3">
                  {/* Un nom long passe à la ligne plutôt que d'être coupé (« Collonge-Bellerive, GE » à 1024 px). */}
                  <span className="min-w-0 text-small font-medium text-fg">{communePlace(c.label, canton)}</span>
                  <span className="shrink-0 text-small text-fg-2 tabular-nums">
                    {formatCount(c.relevant)}
                    <span className="sr-only"> projet{c.relevant > 1 ? "s" : ""} pertinent{c.relevant > 1 ? "s" : ""}</span>
                  </span>
                </span>
                <span className="mt-1.5 block h-2" aria-hidden>
                  <span
                    className="block h-full rounded-[2px]"
                    style={{ width: `${Math.max(4, Math.round((c.relevant / max) * 100))}%`, backgroundImage: HATCH }}
                  />
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
