import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { shortDate } from "@/lib/format";

// Dossiers au même point montrés au plus (place_nearby les renvoie tous, du plus récent au plus ancien).
const MAX_SAME_SPOT = 3;
// Période de place_nearby : publiés depuis 30 jours (glissants, pas le mois civil).
const PERIOD_DAYS = 30;

export type Nearby = { within: number; relevant: number; sameSpot: { id: string; publishedOn: string | null }[] };

/** Réponse de place_nearby (jsonb) ; null sans coordonnées ou si elle est illisible. */
export function readNearby(value: unknown): Nearby | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as { within_1km?: unknown; relevant_1km?: unknown; same_spot?: unknown };
  const spots = Array.isArray(row.same_spot) ? row.same_spot : [];
  return {
    within: Number(row.within_1km ?? 0) || 0,
    relevant: Number(row.relevant_1km ?? 0) || 0,
    sameSpot: spots
      .filter((s): s is { id: string; published_on?: unknown } => typeof s === "object" && s !== null && typeof (s as { id?: unknown }).id === "string")
      .slice(0, MAX_SAME_SPOT)
      .map((s) => ({ id: s.id, publishedOn: typeof s.published_on === "string" ? s.published_on : null })),
  };
}

/** Jour AAAA-MM-JJ, n jours plus tôt (lu à midi UTC : le jour ne bouge pas avec le fuseau). */
function daysBefore(day: string, days: number) {
  return new Date(Date.parse(`${day}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}

/** Phrase terminée par un point, sans en doubler un (« Publiés depuis le 2 oct. »). */
function sentence(text: string) {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** « 42 dossiers à moins de 1 km, dont 30 pertinents. » ; « Aucun autre dossier à moins de 1 km sur cette période. » */
function countSentence(within: number, relevant: number) {
  if (within === 0) return "Aucun autre dossier à moins de 1 km sur cette période.";
  const files = `${formatCount(within)} ${within > 1 ? "dossiers" : "dossier"} à moins de 1 km`;
  if (relevant === 0) return `${files}, aucun pertinent.`;
  return `${files}, dont ${formatCount(relevant)} ${relevant > 1 ? "pertinents" : "pertinent"}.`;
}

/**
 * « Autour, ce mois-ci » (base locale) : dossiers publiés à moins de 1 km depuis 30 jours, dont pertinents ; dossiers déjà
 * déposés au même point (15 m), un renvoi puis un nouveau dépôt ; lien vers la carte centrée sur le projet.
 */
export function LieuAutour({
  projectId,
  nearby,
  headings,
  today,
}: {
  projectId: string;
  nearby: Nearby;
  /** Titres affichés (displayHeading) des dossiers au même point, par identifiant. */
  headings: Map<string, string>;
  today: string;
}) {
  const spots = nearby.sameSpot.filter((s) => headings.has(s.id));
  return (
    <Panel title="Autour, ce mois-ci">
      <div className="space-y-4">
        <div className="space-y-1">
          <p className="text-small text-muted">{sentence(`Publiés depuis le ${shortDate(daysBefore(today, PERIOD_DAYS), today)}`)}</p>
          <p className="text-fg">{countSentence(nearby.within, nearby.relevant)}</p>
        </div>
        {spots.length > 0 && (
          <div>
            <h3 className="text-small font-medium text-fg-2">Au même endroit</h3>
            <ul className="mt-2 divide-y divide-line">
              {spots.map((s) => (
                <li key={s.id} className="py-2.5 first:pt-0 last:pb-0">
                  <p className="text-small text-muted">{sentence(s.publishedOn ? `Déjà déposé ici le ${shortDate(s.publishedOn, today)}` : "Déjà déposé ici")}</p>
                  <Link href={`/chantiers/${s.id}?depuis=projets`} className="line-clamp-2 font-medium text-accent hover:underline">
                    {headings.get(s.id)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* En bas du panneau : la colonne de droite est trop étroite pour le titre et le lien sur une ligne. */}
        <Link
          href={`/carte?autour=${projectId}`}
          className="inline-flex min-h-(--control-h) items-center font-medium text-accent hover:underline pointer-fine:min-h-0"
        >
          Voir sur la carte
        </Link>
      </div>
    </Panel>
  );
}
