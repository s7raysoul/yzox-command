import { Deadline } from "@/components/ui/deadline";
import { Metre } from "@/components/ui/metre";
import { Montant } from "@/components/ui/montant";
import { triProgressSentence } from "@/today/rules";
import type { Geste } from "@/today/types";
import { GesteIcon } from "./geste-icon";
import { GesteButton, GesteCompanies, type CompanyMarks } from "./geste-row";
import { DismissButton, HandledButton } from "./handled-button";

/**
 * « Maintenant » : la chose à faire la plus importante, sans libellé visible (son titre est le h2 de la section). Elle porte
 * le seul bouton principal de la page, en 48 px, visible sans défiler au téléphone.
 */
export function NowCard({ geste, today, marks }: { geste: Geste; today: string; marks: CompanyMarks }) {
  return (
    <section aria-label="Maintenant" className="min-w-0 space-y-4 rounded-panel border border-line-strong bg-surface p-5 lg:p-6">
      <div className="flex min-w-0 items-center gap-3">
        <GesteIcon kind={geste.kind} tone={geste.tone} />
        <GesteCompanies companies={geste.companies} marks={marks} className="flex-1" />
        {geste.due && <Deadline date={geste.due.date} label={geste.due.label} today={today} className="ml-auto" />}
      </div>

      <div className="space-y-1.5">
        <h2 id="maintenant-titre" tabIndex={-1} className="font-display text-[22px] leading-[26px] text-fg lg:text-[26px] lg:leading-[30px]">
          {geste.title}
        </h2>
        {geste.detail && <p className="text-body text-fg-2">{geste.detail}</p>}
      </div>

      {geste.amount && (
        <p className="text-fg">
          <Montant value={geste.amount.value} tax={geste.amount.tax} size="xl" />
        </p>
      )}

      {geste.tri && (
        <div className="space-y-1">
          <Metre target={geste.tri.target} segments={geste.tri.segments} size="lg" />
          <p className="text-small text-muted tabular-nums">{triProgressSentence(geste.tri)}</p>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <GesteButton action={geste.primary} variant="primary" className="h-12 w-full text-body sm:w-auto" />
        {geste.secondary && <GesteButton action={geste.secondary} variant="secondary" className="w-full sm:w-auto" />}
        {geste.handleQuoteId && <HandledButton quoteId={geste.handleQuoteId} gesteKey={geste.key} className="w-full sm:w-auto" />}
        {geste.dismissQuoteId && <DismissButton quoteId={geste.dismissQuoteId} gesteKey={geste.key} size="sm" className="w-full sm:w-auto" />}
      </div>
    </section>
  );
}
