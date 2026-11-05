import Link from "next/link";
import { Deadline } from "@/components/ui/deadline";
import { Metre } from "@/components/ui/metre";
import { Montant } from "@/components/ui/montant";
import { natureDe, triProgressSentence } from "@/today/rules";
import type { Geste } from "@/today/types";
import { GesteButton } from "./geste-button";
import { DismissButton, HandledButton } from "./handled-button";

/**
 * « Maintenant » : la chose à faire la plus importante, dans un cadre fort (il porte une décision). En tête
 * « Maintenant » (à l'encre : ni compteur ni jour), sa nature et son échéance ; puis le sigle du devis (lien souligné vers
 * sa fiche : au téléphone, la barre du pouce n'a pas toujours « Ouvrir le devis ») et le montant, le titre (h2), le
 * détail. Au téléphone, ses boutons sont dans la barre du pouce (BarreMaintenant) ; à l'ordinateur, dans la carte.
 */
export function NowCard({ geste, today }: { geste: Geste; today: string }) {
  const amount = geste.amount && <Montant value={geste.amount.value} tax={geste.amount.tax} size="l" className="shrink-0 text-fg" />;
  return (
    // gap et non space-y : la rangée de boutons de l'ordinateur, cachée au téléphone, reste le dernier enfant ; avec
    // space-y, le détail garderait 8 px de marge basse sous lui.
    <section aria-label="Maintenant" className="flex min-w-0 flex-col gap-2 rounded-panel border border-line-strong bg-surface p-4 lg:gap-3 lg:p-6">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-small font-semibold text-fg">Maintenant</span>
        <span className="min-w-0 text-small text-muted">{natureDe(geste)}</span>
        {geste.due && (
          <Deadline
            date={geste.due.date}
            label={geste.due.label}
            kind={geste.due.kind}
            passe={geste.due.passe}
            today={today}
            className="ml-auto"
          />
        )}
      </div>

      {geste.devisRef && (
        <div className="flex min-w-0 items-center justify-between gap-3">
          {geste.devisHref ? (
            // Cible de 44 px sans agrandir la ligne (-my-3) : la hauteur reste celle du montant.
            <Link href={geste.devisHref} className="-my-3 inline-flex min-h-11 min-w-0 items-center text-small font-medium text-accent">
              <span className="truncate">{geste.devisRef}</span>
            </Link>
          ) : (
            <span className="min-w-0 truncate text-small font-medium text-fg">{geste.devisRef}</span>
          )}
          {amount}
        </div>
      )}

      <h2 id="maintenant-titre" tabIndex={-1} className="font-display text-[24px] leading-[30px] text-fg lg:text-[26px] lg:leading-8">
        {geste.title}
      </h2>

      {(geste.detail || (!geste.devisRef && amount)) && (
        <div className="flex min-w-0 items-start justify-between gap-3">
          {/* Une ligne en Soleil sous 380 px (iPhone mini et SE) : avec la barre du pouce de 105 px, trois choses à faire
              tiennent encore au-dessus d'elle à 375 × 728. Sélecteur .coque[data-soleil] : il passe devant max-lg. */}
          {geste.detail && (
            <p className="min-w-0 text-body text-fg-2 max-lg:line-clamp-2 max-[380px]:[.coque[data-soleil]_&]:line-clamp-1">{geste.detail}</p>
          )}
          {!geste.devisRef && amount}
        </div>
      )}

      {geste.tri && (
        <div className="space-y-1 pt-1">
          <Metre target={geste.tri.target} segments={geste.tri.segments} size="lg" />
          <p className="text-small text-muted tabular-nums">{triProgressSentence(geste.tri)}</p>
        </div>
      )}

      {/* À l'ordinateur seulement : au téléphone, les mêmes gestes sont dans la barre du pouce. */}
      <div className="flex flex-wrap items-center gap-2 pt-2 max-lg:hidden">
        <GesteButton action={geste.primary} variant="primary" className="h-12 text-body" />
        {geste.secondary && <GesteButton action={geste.secondary} variant="secondary" />}
        {geste.handleQuoteId && <HandledButton quoteId={geste.handleQuoteId} gesteKey={geste.key} />}
        {geste.dismissQuoteId && <DismissButton quoteId={geste.dismissQuoteId} gesteKey={geste.key} size="sm" />}
      </div>
    </section>
  );
}
