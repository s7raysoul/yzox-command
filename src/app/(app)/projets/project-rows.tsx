"use client";

import Link from "next/link";
import type { Material } from "@/brand/material";
import { Cote } from "@/components/ui/cote";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Sceau } from "@/components/ui/sceau";
import { SCORE_LABELS, ScoreBars } from "@/components/ui/score";
import { Tag } from "@/components/ui/tag";
import { shortDate } from "@/lib/format";

// Lignes de Projets rendues par un composant client, comme les lettres d'À valider : la page ne transmet que les données
// de chaque ligne (titre et résumé déjà calculés), au lieu de l'arbre de trente lignes de composants serveur.

const SHOWN_COMPANIES = 3;

export type ConcernedCompany = { id: string; short: string; letters: string; material: Material; score: number };

export type ProjectRowItem = {
  id: string;
  /** Rang dans la liste, à partir de 1 : ancre `#projet-31` d'« Afficher 30 de plus ». */
  rank: number;
  href: string;
  /** Titre affiché (`displayHeading`) et résumé de l'IA quand le titre est officiel. */
  heading: string;
  summary: string | null;
  kind: string;
  canton: string;
  /** « Lancy, GE ». */
  place: string;
  published_on: string | null;
  inquiry_end: string | null;
  offer_deadline: string | null;
  /** Fin de la fenêtre (project_overview) : délai d'offre ou fin d'enquête, jour suisse. */
  window_end: string | null;
  companies: ConcernedCompany[];
};

/** Les lignes de la liste, dans l'ordre reçu (`<ul>` posé par la page). */
export function ProjectRows({ rows, today }: { rows: ProjectRowItem[]; today: string }) {
  return rows.map((row) => <ProjectRow key={row.id} row={row} today={today} />);
}

/**
 * Une ligne : la Cote de la fenêtre en tête (colonne vertébrale de la liste), le titre en lien sur toute la ligne, le résumé
 * quand le titre est officiel, la commune et l'échéance ; à droite (dessous au téléphone), les entreprises concernées.
 */
function ProjectRow({ row: p, today }: { row: ProjectRowItem; today: string }) {
  const tender = p.kind === "appel_offres";
  // Pas de Cote sans fin publiée (enquêtes genevoises), pour une fenêtre close, ni pour un appel d'offres sans publication.
  const withCote = p.window_end != null && p.window_end >= today && (!tender || p.published_on != null);
  return (
    // Toute la ligne ouvre la fiche (lien du titre étendu). Panneau sans en-tête : au survol, la première ligne suit l'arrondi.
    <li id={`projet-${p.rank}`} className="relative scroll-mt-24 px-5 py-4 transition-colors first:rounded-t-[15px] hover:bg-surface-2 lg:px-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-8">
        <div className="min-w-0 flex-1 space-y-1.5">
          {withCote && (
            <Cote
              size="sm"
              start={p.published_on}
              end={p.window_end}
              endTime={tender ? p.offer_deadline : null}
              endLabel={tender ? "Délai d'offre" : "Fin d'enquête"}
              startLabel={p.canton === "GE" ? "Déposé le" : undefined}
              today={today}
              className="-mx-2 pb-0.5"
            />
          )}
          <h2 className="text-body font-medium font-stretch-normal tracking-normal text-fg">
            <Link href={p.href} className="line-clamp-2 after:absolute after:inset-0 hover:text-accent">
              {p.heading}
            </Link>
          </h2>
          {p.summary && <p className="line-clamp-2 text-small text-muted">{p.summary}</p>}
          <Meta className="pt-0.5">
            <MetaItem kind="place">{p.place}</MetaItem>
            <Tag kind={p.kind} />
            <ProjectDeadline offerDeadline={p.offer_deadline} inquiryEnd={p.inquiry_end} today={today} />
          </Meta>
        </div>
        <ConcernedCompanies companies={p.companies} />
      </div>
    </li>
  );
}

/**
 * Entreprises concernées : 3 au plus (score décroissant, puis nom), puis « +2 ». Sur ordinateur, sceau, nom court et barres ;
 * au téléphone, le sceau et les barres. Une seule liste pour les deux tailles (chaque sceau porte son motif : deux listes
 * doublaient le poids des lignes) : le sceau est nommé (« FS Chauffage, très pertinent ») aux deux tailles, et le nom écrit
 * sur ordinateur n'est pas relu.
 */
function ConcernedCompanies({ companies }: { companies: ConcernedCompany[] }) {
  if (companies.length === 0) return null;
  const sorted = [...companies].sort((a, b) => b.score - a.score || a.short.localeCompare(b.short, "fr"));
  const shown = sorted.slice(0, SHOWN_COMPANIES);
  const others = sorted.slice(SHOWN_COMPANIES).map((c) => c.short);
  const label = (c: ConcernedCompany) => `${c.short}, ${(SCORE_LABELS[c.score] ?? "non évalué").toLowerCase()}`;
  // Au-dessus du lien étendu : l'info-bulle qui nomme les autres entreprises reste lisible.
  const rest = others.length > 0 && (
    <span title={others.join(", ")} className="relative">
      <Tag>
        <span aria-hidden>+{others.length}</span>
        <span className="sr-only">
          et {others.length} autre{others.length > 1 ? "s" : ""} : {others.join(", ")}
        </span>
      </Tag>
    </span>
  );
  return (
    <ul
      aria-label="Entreprises concernées"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 lg:w-56 lg:shrink-0 lg:flex-col lg:flex-nowrap lg:items-stretch"
    >
      {shown.map((c) => (
        <li key={c.id} className="inline-flex min-w-0 items-center gap-1.5 lg:flex lg:gap-2">
          <Sceau letters={c.letters} material={c.material} size={24} label={label(c)} />
          <span aria-hidden className="min-w-0 flex-1 truncate text-small text-fg-2 max-lg:hidden">
            {c.short}
          </span>
          <ScoreBars score={c.score} />
        </li>
      ))}
      {rest && <li>{rest}</li>}
    </ul>
  );
}

/** Échéance d'un projet : délai d'offre (appel d'offres), sinon fin d'enquête ; une enquête close n'est pas une alerte. */
function ProjectDeadline({ offerDeadline, inquiryEnd, today }: { offerDeadline: string | null; inquiryEnd: string | null; today: string }) {
  if (offerDeadline) return <Deadline date={offerDeadline} label="Délai d'offre" today={today} showDate />;
  if (!inquiryEnd) return null;
  if (inquiryEnd < today) return <span className="text-muted tabular-nums">Enquête close le {shortDate(inquiryEnd, today)}</span>;
  return <Deadline date={inquiryEnd} label="Fin d'enquête" today={today} showDate />;
}
