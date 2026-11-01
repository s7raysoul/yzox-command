import { MapPinOff } from "lucide-react";
import Link from "next/link";
import { LineIllustration } from "@/components/ui/line-illustration";
import { Matiere } from "@/components/ui/matiere";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel } from "@/components/ui/panel";
import { SiteThumb } from "@/components/ui/site-thumb";
import { shortDate } from "@/lib/format";
import { formatChf } from "@/offers/outcomes";
import type { LastWin } from "@/today/types";
import { shortCompanyName } from "../tri/labels";

/**
 * « Dernier chantier gagné » (14 derniers jours) : la vraie vue aérienne de la parcelle si elle est connue, sinon le dessin
 * au trait ; toute la carte mène à « Chantier signé ». Un montant à zéro (envoi gagné sans montant noté) n'est pas affiché.
 */
export function LastWinCard({ win, today }: { win: LastWin; today: string }) {
  // Montant TTC : seul un devis signé en ligne en a un ; les autres gains sont notés à la main dans le suivi.
  const signed = win.kind === "devis" && win.amount.tax === "TTC";
  const day = (shortDate(win.at, today) ?? "").replace(/^1 /, "1er ");
  const located = win.lat != null && win.lon != null;

  return (
    <Panel title="Dernier chantier gagné" flush>
      <Link href={`/gagne/${win.kind}/${win.id}`} className="@container mx-2 mb-1 block rounded-row p-3 transition-colors hover:bg-surface-2 lg:mx-3">
        {located ? (
          <SiteThumb lat={win.lat} lon={win.lon} label={win.place} zoom={18} className="h-[120px] rounded-row lg:h-40" />
        ) : (
          <div className="grid h-[120px] place-items-center rounded-row bg-surface-2 lg:h-40">
            <LineIllustration src="/plan/sans-vue.svg" className="h-[90px] w-[120px]" fallback={<MapPinOff className="size-6 text-muted" aria-hidden />} />
          </div>
        )}
        {/* Montant sous le nom quand la carte est étroite (colonne de droite à 1024 px), à droite sinon. */}
        <div className="mt-3 flex min-w-0 flex-col gap-1.5 @2xs:flex-row @2xs:items-start @2xs:justify-between @2xs:gap-4">
          <div className="min-w-0">
            <p className="line-clamp-2 font-medium text-fg">{win.client ?? win.title}</p>
            <Meta className="mt-1">
              <MetaItem icon={<Matiere kind={win.company.material} />} title={win.company.name}>
                {shortCompanyName(win.company.name)}
              </MetaItem>
            </Meta>
          </div>
          <div className="shrink-0 @2xs:text-right">
            {win.amount.value > 0 && (
              <p className="font-semibold text-fg tabular-nums">
                {formatChf(win.amount.value)} <span className="text-small font-medium text-muted">{win.amount.tax}</span>
              </p>
            )}
            <p className="text-small text-muted tabular-nums">{signed ? `Signé le ${day}` : `Noté gagné le ${day}`}</p>
          </div>
        </div>
      </Link>
    </Panel>
  );
}
