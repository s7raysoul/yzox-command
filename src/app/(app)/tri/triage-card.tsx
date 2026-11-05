"use client";

import { Clock, Landmark, Mail, Mailbox, Phone, UserRoundSearch } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { zurichDate, zurichTime } from "@/agenda/time";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { SCORE_LABELS, ScoreBars } from "@/components/ui/score";
import { SiteThumb } from "@/components/ui/site-thumb";
import { Tag } from "@/components/ui/tag";
import { daysBetween } from "@/documents/status";
import { clockLabel, shortDate } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { echeance, echeanceCourte } from "@/lib/temps";
import { phraseFenetre, whyText } from "@/triage/priority";
import type { TriageCard } from "./load";

const REACH_ICONS = { email: Mail, telephone: Phone, courrier: Mailbox } as const;

/** Titre affiché d'une carte : celui choisi au chargement (résumé de l'IA d'abord), en casse de phrase s'il crie (simap). */
export function cardHeading(card: Pick<TriageCard, "heading" | "commune">) {
  return displayHeading({ title: card.heading, description: null, nature: null, commune: card.commune });
}

/** Jour de la fenêtre d'une carte (AAAA-MM-JJ à Zurich) : le délai d'offre pour un appel d'offres, sinon la fin d'enquête. */
function windowDay(card: Pick<TriageCard, "kind" | "offerDeadline" | "windowEnd">) {
  return card.kind === "appel_offres" && card.offerDeadline ? zurichDate(card.offerDeadline) : card.windowEnd;
}

/**
 * La ligne « Suivante » : le lieu (« Neuchâtel, NE », tronqué au besoin), le mot court de l'échéance (« J-3 », jamais coupé :
 * c'est la raison d'être de la ligne) et la phrase entière (« Neuchâtel, NE, fin d'enquête dans 3 jours »), lue et en title.
 */
export function suivanteParts(card: TriageCard, today: string) {
  const day = windowDay(card);
  const fait = phraseFenetre(card.kind, day, today);
  return {
    lieu: [card.commune, card.canton].filter(Boolean).join(", "),
    court: echeanceCourte(day, today, card.kind),
    complet: [card.commune, card.canton, fait && fait.charAt(0).toLowerCase() + fait.slice(1)].filter(Boolean).join(", "),
  };
}

// Pastille du bandeau : rouge le jour même seulement ; de demain à J-7, un contour d'encre ; plus loin, le texte seul.
const PILL = "inline-flex h-6 items-center gap-1 rounded-full px-2 text-small font-semibold whitespace-nowrap";

/**
 * Bandeau d'échéance de la carte : la fenêtre en mots complets (« Fin d'enquête aujourd'hui », « Délai d'offre demain, 12 h »),
 * l'heure seulement le jour même et la veille (« 11 h 30 »), comme le lexique du Tri.
 */
function Bandeau({ card, today }: { card: TriageCard; today: string }) {
  const tender = card.kind === "appel_offres";
  const day = windowDay(card);
  const phrase = phraseFenetre(card.kind, day, today);
  const e = echeance(tender && card.offerDeadline ? card.offerDeadline : day, today);
  const soon = day !== null && (e === "jour" || daysBetween(today, day) === 1);
  const clock = tender && card.offerDeadline && soon ? zurichTime(card.offerDeadline) : null;
  const text = phrase ? `${phrase}${clock && clock !== "00:00" ? `, ${clockLabel(clock)}` : ""}` : tender ? "Délai d'offre non publié" : "Fin d'enquête non publiée";
  return (
    <div className="flex h-9 items-center border-b border-line px-4">
      {e === "jour" ? (
        <span className={cn(PILL, "bg-signal text-on-signal")}>
          <Clock className="size-3.5" aria-hidden />
          {text}
        </span>
      ) : e === "semaine" ? (
        <span className={cn(PILL, "bg-surface text-fg ring-1 ring-ink ring-inset")}>{text}</span>
      ) : (
        <span className={cn("truncate text-small font-medium", phrase ? "text-fg-2" : "text-muted")}>{text}</span>
      )}
    </div>
  );
}

/**
 * Vignette aérienne de 64 px : un appui l'ouvre en grand (avec la mention « © swisstopo », trop large pour la vignette).
 * Sans coordonnées (appels d'offres simap), le dessin au trait de SiteThumb, sans bouton.
 */
function Vignette({ card }: { card: TriageCard }) {
  const [open, setOpen] = useState(false);
  const place = [card.commune, card.canton].filter(Boolean).join(", ");
  // Mention et nom de lieu de SiteThumb masqués dans 64 px : la vue agrandie les porte.
  const thumb = <SiteThumb lat={card.lat} lon={card.lon} label={card.commune} className="size-16 rounded-row [&>span]:hidden" />;
  if (card.lat == null || card.lon == null) return thumb;
  const title = `Vue aérienne de ${card.commune || place || "ce chantier"}`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={title} title={title} className="size-16 shrink-0 overflow-hidden rounded-row">
        {thumb}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <div className="px-5 pt-4 pb-5">
          <SiteThumb lat={card.lat} lon={card.lon} label={card.commune} className="h-72 w-full rounded-row sm:h-96" />
        </div>
      </Dialog>
    </>
  );
}

/**
 * Contenu d'une carte du tri, pour tenir dans un écran de téléphone : bandeau d'échéance, cartouche (vignette, commune, type et
 * dossier, publication), titre en lien vers la fiche, raisons du classement, interrupteurs d'entreprise sur une rangée, moyen
 * de joindre. La carte elle-même (geste, focus, annonce) est posée par le paquet (deck.tsx) ; les avis sont dans « À vérifier ».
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
  const why = whyText(card.reasons, { sansFenetre: true });
  const ReachIcon = tender ? Landmark : card.channel ? REACH_ICONS[card.channel] : UserRoundSearch;
  const place = [card.commune, card.canton].filter(Boolean).join(", ");
  // « Déposé le » : date de dépôt de la demande d'autorisation genevoise ; un appel d'offres (simap) est publié, à Genève aussi.
  const deposit = card.canton === "GE" && card.kind === "enquete";
  const published = card.publishedOn ? `${deposit ? "Déposé le" : "Publié le"} ${shortDate(card.publishedOn, today)}` : null;

  return (
    <>
      <Bandeau card={card} today={today} />

      {/* Cartouche, comme au bas d'un plan : la vignette et, sur 3 lignes de 64 px en tout, le lieu, le type et le dossier, la publication. */}
      <div className="grid grid-cols-[64px_1fr] gap-3 border-b border-line px-4 py-2.5">
        <Vignette card={card} />
        <div className="min-w-0">
          <p className={cn("truncate leading-6 font-medium", place ? "text-fg" : "text-muted")}>{place || "Commune non publiée"}</p>
          <p className="flex min-w-0 items-center gap-2 leading-5">
            <Tag kind={card.kind} />
            <span title={card.reference ?? undefined} className="truncate text-small text-muted tabular-nums">
              {card.reference ?? "Dossier non publié"}
            </span>
          </p>
          {published && <p className="truncate text-small leading-5 text-muted">{published}</p>}
        </div>
      </div>

      <div className="space-y-2 p-4">
        <h2 className="line-clamp-2 font-display text-[19px] leading-6 text-fg">
          <Link href={`/projets/${card.projectId}?depuis=tri`} className="hover:underline">
            {cardHeading(card)}
          </Link>
        </h2>

        {why && <p className="line-clamp-1 text-small text-fg-2">Pourquoi en tête : {why.charAt(0).toLowerCase() + why.slice(1)}.</p>}

        {card.companies.length > 0 ? (
          // « Pour » n'est plus écrit (il reste lu) : une seule rangée de 1 à 5 interrupteurs tient dans 272 px utiles.
          <div role="group" aria-label="Garder pour" className="grid grid-flow-col auto-cols-fr gap-2">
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
                    "flex h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-control px-1 transition-colors disabled:opacity-50",
                    on ? "border border-ink bg-ink text-on-ink" : "border-[length:var(--trait-champ)] border-line-strong bg-surface text-fg-2 hover:bg-surface-2",
                  )}
                >
                  <span aria-hidden className="max-w-full truncate text-[17px] leading-5 font-semibold [font-stretch:88%]">
                    {company.letters}
                  </span>
                  <ScoreBars score={company.score} forme="rangee" sur={on ? "encre" : "surface"} />
                  <span className="sr-only">
                    {`${company.name}, ${SCORE_LABELS[company.score] ?? "non évalué"}`}
                    {company.sent && ", déjà contactée pour ce chantier"}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-small text-fg-2">Aucune entreprise active n&apos;est concernée.</p>
        )}

        <p className="flex items-center gap-2 text-fg-2">
          <ReachIcon className="size-4 shrink-0 text-muted" aria-hidden />
          <span className="sr-only">Joindre : </span>
          <span title={card.reach} className="min-w-0 flex-1 truncate">
            {card.reach}
          </span>
          {card.planPublished && (
            // 44 px de cible sans grandir la ligne : la marge négative la garde à 24 px.
            <Link href={`/projets/${card.projectId}?depuis=tri#plans`} className="-my-2.5 inline-flex min-h-11 shrink-0 items-center text-small font-medium text-accent">
              Plan publié
            </Link>
          )}
        </p>
      </div>
    </>
  );
}
