import { ChevronRight, Mail, Phone } from "lucide-react";
import Link from "next/link";
import type { CompanyMark } from "@/brand/company-marks-from";
import { markLetters } from "@/brand/mark";
import { ButtonLink, buttonClass, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Metre } from "@/components/ui/metre";
import { Montant } from "@/components/ui/montant";
import { Panel, listClass } from "@/components/ui/panel";
import type { Geste, GesteAction } from "@/today/types";
import { shortCompanyName } from "../tri/labels";
import { GesteIcon } from "./geste-icon";
import { DismissButton, HandledButton } from "./handled-button";

/** Sceaux des entreprises du plan (lettres avec voisines), lus avec le plan : aucune lecture de plus. */
export type CompanyMarks = ReadonlyMap<string, CompanyMark>;

// Choses à faire visibles sous « Ensuite » ; les suivantes sont repliées.
const SHOWN = 6;

/**
 * Bouton d'une chose à faire : lien de l'application, ou lien tel: et mailto: qui ouvrent le téléphone et la messagerie
 * du patron (rien ne part de l'application).
 */
export function GesteButton({
  action,
  variant,
  size,
  className,
}: {
  action: GesteAction;
  variant: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  if (action.kind === "tel" || action.kind === "mailto") {
    return (
      <a href={action.href} className={buttonClass({ variant, size, className })}>
        {action.kind === "tel" ? <Phone aria-hidden /> : <Mail aria-hidden />}
        {action.label}
      </a>
    );
  }
  return (
    <ButtonLink href={action.href} variant={variant} size={size} className={className}>
      {action.label}
    </ButtonLink>
  );
}

/** Entreprises concernées : le sceau (lettres avec voisines, « FSC ») et le nom court de chacune. */
export function GesteCompanies({ companies, marks, className }: { companies: Geste["companies"]; marks: CompanyMarks; className?: string }) {
  if (companies.length === 0) return null;
  return (
    <Meta className={className}>
      {companies.map((c) => {
        const seal = { letters: marks.get(c.id)?.letters ?? markLetters(c.name), material: c.material };
        return (
          <MetaItem key={c.id} kind="company" marks={[seal]} title={c.name}>
            {shortCompanyName(c.name)}
          </MetaItem>
        );
      })}
    </Meta>
  );
}

/** Page de la chose à faire pour le titre de la ligne : le premier bouton qui reste dans l'application. */
function pageHref(geste: Geste) {
  return [geste.primary, geste.secondary].find((action) => action && (action.kind ?? "link") === "link")?.href ?? null;
}

/**
 * Ligne de « Ensuite » : rond teinté, titre (le lien), détail, entreprises ; à droite le montant et l'échéance. Les boutons
 * restent visibles sous le texte, en secondaire : le seul bouton principal de la page est celui de « Maintenant ».
 */
export function GesteRow({ geste, today, marks }: { geste: Geste; today: string; marks: CompanyMarks }) {
  const href = pageHref(geste);
  return (
    <li className="flex min-w-0 gap-3 px-5 py-4 lg:px-6">
      <GesteIcon kind={geste.kind} tone={geste.tone} size={36} />
      {/* Montant à droite selon la largeur de la ligne, pas de l'écran : à 1024 px, la colonne de gauche ne laisse que 295 px au texte. */}
      <div className="@container flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex min-w-0 flex-col gap-2 @sm:flex-row @sm:items-start @sm:justify-between @sm:gap-4">
          <div className="min-w-0 space-y-1">
            <p className="line-clamp-2 font-medium text-fg">
              {href ? (
                <Link href={href} className="hover:underline">
                  {geste.title}
                </Link>
              ) : (
                geste.title
              )}
            </p>
            {geste.detail && <p className="text-small text-muted">{geste.detail}</p>}
            <GesteCompanies companies={geste.companies} marks={marks} />
            {geste.tri && <Metre target={geste.tri.target} segments={geste.tri.segments} size="sm" className="max-w-80 pt-1.5" />}
          </div>
          {(geste.amount || geste.due) && (
            <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 @sm:flex-col @sm:items-end">
              {geste.amount && (
                <p className="text-fg">
                  <Montant value={geste.amount.value} tax={geste.amount.tax} size="m" />
                </p>
              )}
              {geste.due && <Deadline date={geste.due.date} label={geste.due.label} today={today} />}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <GesteButton action={geste.primary} variant="secondary" size="sm" />
          {geste.handleQuoteId && <HandledButton quoteId={geste.handleQuoteId} gesteKey={geste.key} size="sm" />}
          {geste.dismissQuoteId && <DismissButton quoteId={geste.dismissQuoteId} gesteKey={geste.key} size="sm" />}
        </div>
      </div>
    </li>
  );
}

/** « Ensuite » : les choses à faire après « Maintenant », six visibles, les autres dans un repli sans JavaScript. */
export function Ensuite({ gestures, today, marks }: { gestures: Geste[]; today: string; marks: CompanyMarks }) {
  if (gestures.length === 0) return null;
  const shown = gestures.slice(0, SHOWN);
  const folded = gestures.slice(SHOWN);
  return (
    <Panel title="Ensuite" flush>
      <ul className={listClass}>
        {shown.map((geste) => (
          <GesteRow key={geste.key} geste={geste} today={today} marks={marks} />
        ))}
      </ul>
      {folded.length > 0 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-5 text-small font-medium text-fg-2 hover:text-fg lg:px-6 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 text-muted group-open:rotate-90" aria-hidden />
            Et {folded.length} {folded.length > 1 ? "autres choses" : "autre chose"} à faire
          </summary>
          <ul className={cn(listClass, "border-t border-line")}>
            {folded.map((geste) => (
              <GesteRow key={geste.key} geste={geste} today={today} marks={marks} />
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}
