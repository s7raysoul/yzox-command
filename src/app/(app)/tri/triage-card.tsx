import { LandPlot, Landmark, Mail, Mailbox, Phone, UserRoundSearch } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { Cote } from "@/components/ui/cote";
import { Matiere } from "@/components/ui/matiere";
import { Meta, MetaItem } from "@/components/ui/meta";
import { SCORE_LABELS, ScoreBadge, ScoreBars } from "@/components/ui/score";
import { SiteThumb } from "@/components/ui/site-thumb";
import { Tag } from "@/components/ui/tag";
import { displayHeading } from "@/lib/sentence-case";
import { joinFr, whyText } from "./labels";
import type { TriageCard } from "./load";

const REACH_ICONS = { email: Mail, telephone: Phone, courrier: Mailbox } as const;

/** Titre affiché d'une carte : celui choisi au chargement (résumé de l'IA d'abord), en casse de phrase s'il crie (simap). */
export function cardHeading(card: Pick<TriageCard, "heading" | "commune">) {
  return displayHeading({ title: card.heading, description: null, nature: null, commune: card.commune });
}

/** Phrase terminée par un point, sans en doubler un (« Ferme le 14 nov. »). */
function sentence(text: string) {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * Contenu d'une carte du tri : vue aérienne, cartouche (commune, dossier, cote de la fenêtre), résumé, raisons du classement,
 * entreprises à cocher, moyen de joindre le bureau. La carte elle-même (geste, focus, annonce) est posée par le paquet (deck.tsx).
 */
export function TriageCardView({
  card,
  today,
  checked,
  onToggle,
}: {
  card: TriageCard;
  today: string;
  /** Entreprises cochées pour le message commun. */
  checked: ReadonlySet<string>;
  onToggle: (companyId: string) => void;
}) {
  const tender = card.kind === "appel_offres";
  const why = card.reasons.length > 0 ? sentence(whyText(card.reasons)) : null;
  const drafts = card.companies.filter((c) => c.draft && !c.sent).map((c) => c.shortName);
  const ReachIcon = tender ? Landmark : card.channel ? REACH_ICONS[card.channel] : UserRoundSearch;
  const parcel = card.parcel ? (/^parcelle/i.test(card.parcel) ? card.parcel : `Parcelle ${card.parcel}`) : null;

  return (
    <>
      {/* Hauteur mesurée : avec les avis et le guide, le titre de la carte reste au-dessus de la barre collée (390 × 844, 1280 × 800). */}
      <SiteThumb lat={card.lat} lon={card.lon} label={card.commune} className="h-36 lg:h-52" />

      {/* Cartouche, comme au bas d'un plan : commune et dossier, puis la cote de la fenêtre sur toute la largeur. */}
      <div className="border-y border-line">
        <dl className="grid grid-cols-2 divide-x divide-line">
          <div className="min-w-0 px-5 py-2.5">
            <dt className="text-small text-muted">Commune</dt>
            <dd className="truncate font-medium text-fg tabular-nums">{[card.commune, card.canton].filter(Boolean).join(", ") || "Non publiée"}</dd>
          </div>
          <div className="min-w-0 px-5 py-2.5">
            <dt className="text-small text-muted">Dossier</dt>
            <dd title={card.reference ?? undefined} className={cn("truncate font-medium tabular-nums", card.reference ? "text-fg" : "text-muted")}>
              {card.reference ?? "Non publié"}
            </dd>
          </div>
        </dl>
        <div className="border-t border-line px-5 py-3">
          <Cote
            start={card.publishedOn}
            end={card.windowEnd}
            endTime={tender ? card.offerDeadline : null}
            endLabel={tender ? "Délai d'offre" : "Fin d'enquête"}
            startLabel={card.canton === "GE" ? "Déposé le" : undefined}
            today={today}
          />
        </div>
      </div>

      <div className="space-y-4 p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Tag kind={card.kind} />
            <ScoreBadge score={card.bestScore} />
          </div>
          <h2 className="line-clamp-3 font-display text-section text-fg">{cardHeading(card)}</h2>
          {(card.address || parcel) && (
            <Meta>
              <MetaItem kind="place" wrap>
                {card.address}
              </MetaItem>
              <MetaItem icon={<LandPlot aria-hidden />}>{parcel}</MetaItem>
            </Meta>
          )}
        </div>

        {why && <p className="text-small text-fg-2">Pourquoi en tête : {why}</p>}

        <div>
          <p id={`entreprises-${card.projectId}`} className="text-small text-muted">
            Entreprises concernées
          </p>
          {card.companies.length > 0 ? (
            <div role="group" aria-labelledby={`entreprises-${card.projectId}`} className="mt-2 flex flex-wrap gap-2">
              {card.companies.map((company) => {
                const on = checked.has(company.id);
                return (
                  <button
                    key={company.id}
                    type="button"
                    aria-pressed={on}
                    disabled={company.sent}
                    title={company.name}
                    onClick={() => onToggle(company.id)}
                    className={cn(
                      "inline-flex h-(--control-h) max-w-full items-center gap-1.5 rounded-full border px-2.5 text-small font-medium transition-colors disabled:opacity-50",
                      on ? "border-accent bg-accent-soft text-accent" : "border-line-strong text-muted hover:border-faint hover:text-fg-2",
                    )}
                  >
                    <Matiere kind={company.material} />
                    <span className="truncate">{company.shortName}</span>
                    <ScoreBars score={company.score} />
                    <span className="sr-only">
                      {`, ${SCORE_LABELS[company.score] ?? "non évalué"}`}
                      {company.sent && ", déjà contactée pour ce chantier"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="mt-1 text-small text-fg-2">Aucune entreprise active n&apos;est concernée.</p>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-small text-muted">Joindre</p>
          <p className="flex items-start gap-2 text-fg-2">
            <ReachIcon className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 break-words">{card.reach}</span>
          </p>
          {(card.planPublished || card.contacted || drafts.length > 0) && (
            <div className="flex flex-wrap gap-2">
              {card.planPublished && <Badge tone="accent">Plan publié : devis possible</Badge>}
              {card.contacted && <Badge tone="warning">{card.contacted}</Badge>}
              {drafts.length > 0 && <Badge>Brouillon déjà prêt pour {joinFr(drafts)}</Badge>}
            </div>
          )}
        </div>

        <Link href={`/projets/${card.projectId}?depuis=tri`} className="-my-2 inline-flex min-h-(--control-h) items-center text-small font-medium text-accent hover:underline">
          Voir la fiche du projet
        </Link>
      </div>
    </>
  );
}
