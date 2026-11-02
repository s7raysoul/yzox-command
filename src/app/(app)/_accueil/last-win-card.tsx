import { MapPinOff } from "lucide-react";
import Link from "next/link";
import { Coupe } from "@/components/ui/coupe";
import { LineIllustration } from "@/components/ui/line-illustration";
import { Matiere } from "@/components/ui/matiere";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Montant } from "@/components/ui/montant";
import { Panel } from "@/components/ui/panel";
import { SiteThumb } from "@/components/ui/site-thumb";
import { shortDate } from "@/lib/format";
import { coupeGeometry } from "@/quotes/coupe";
import type { LastWin } from "@/today/types";
import { shortCompanyName } from "../tri/labels";
import type { CompanyMarks } from "./geste-row";

/**
 * « Dernier chantier gagné » (14 derniers jours) : la vraie vue aérienne de la parcelle si elle est connue ; sinon la coupe
 * du devis (au moins 2 couches comptées), décorative dans le lien ; sinon le dessin au trait. Toute la carte mène à
 * « Chantier signé ». Un montant à zéro (envoi gagné sans montant noté) n'est pas affiché.
 */
export function LastWinCard({ win, today, marks }: { win: LastWin; today: string; marks: CompanyMarks }) {
  // Montant TTC : seul un devis signé en ligne en a un ; les autres gains sont notés à la main dans le suivi.
  const signed = win.kind === "devis" && win.amount.tax === "TTC";
  const day = shortDate(win.at, today) ?? "";
  const located = win.lat != null && win.lon != null;
  // Le plan ne garde que le nom de l'entreprise : son sceau est retrouvé parmi ceux du plan.
  const mark = [...marks.values()].find((m) => m.name === win.company.name);

  return (
    <Panel title="Dernier chantier gagné" flush>
      <Link href={`/gagne/${win.kind}/${win.id}`} className="@container mx-2 mb-1 block rounded-row p-3 transition-colors hover:bg-surface-2 lg:mx-3">
        {located ? (
          <SiteThumb lat={win.lat} lon={win.lon} label={win.place} zoom={18} className="h-[120px] rounded-row lg:h-40" />
        ) : win.coupe ? (
          // Une géométrie par hauteur d'écran (120 px, puis 160 px dès 1024 px) : un SVG étiré déformerait la hachure.
          <div className="rounded-row border border-line bg-surface px-4 py-3">
            <Coupe geometry={coupeGeometry(win.coupe, { height: 120, title: "Devis" })} variant="vignette" className="lg:hidden" />
            <Coupe geometry={coupeGeometry(win.coupe, { height: 160, title: "Devis" })} variant="vignette" className="max-lg:hidden" />
          </div>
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
              {mark ? (
                <MetaItem kind="company" marks={[{ letters: mark.letters, material: mark.material }]} title={win.company.name}>
                  {mark.short}
                </MetaItem>
              ) : (
                <MetaItem icon={<Matiere kind={win.company.material} />} title={win.company.name}>
                  {shortCompanyName(win.company.name)}
                </MetaItem>
              )}
            </Meta>
          </div>
          <div className="shrink-0 @2xs:text-right">
            {win.amount.value > 0 && (
              <p className="text-fg">
                <Montant value={win.amount.value} tax={win.amount.tax} size="m" />
              </p>
            )}
            <p className="text-small text-muted tabular-nums">{signed ? `Signé le ${day}` : `Noté gagné le ${day}`}</p>
          </div>
        </div>
      </Link>
    </Panel>
  );
}
