"use client";

import Link from "next/link";
import { zurichDate } from "@/agenda/time";
import type { Material } from "@/brand/material";
import { Badge } from "@/components/ui/badge";
import { Bande, bandeDe, type BandeTon } from "@/components/ui/bande";
import { Cote } from "@/components/ui/cote";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Sceau } from "@/components/ui/sceau";
import { SCORE_LABELS, ScoreBars } from "@/components/ui/score";
import { Tag } from "@/components/ui/tag";
import { shortDate } from "@/lib/format";
import { echeance } from "@/lib/temps";
import { decisionPastille } from "@/triage/liasses";
import { lowerFirst } from "@/app/(app)/tri/labels";
import { REASON_OPTIONS } from "../tri/reason-sheet";

// Lignes de Projets rendues par un composant client, comme les lettres d'À valider : la page ne transmet que les données
// de chaque ligne (titre et résumé déjà calculés), au lieu de l'arbre de trente lignes de composants serveur. Le registre
// (?etat=) change la bande, l'échéance et la pastille de décision : un chantier décidé ou fermé ne porte jamais de rouge.

/** États du registre (project_overview, p_etat). */
export type Etat = "a_trier" | "gardes" | "plus_tard" | "ecartes" | "fermes_sans_decision";

/** Décision du tri d'une ligne (project_overview) ; null : pas de décision. */
export type RowDecision = {
  decision: string;
  reason: string | null;
  snoozeUntil: string | null;
  snoozePermit: boolean;
  decidedAt: string | null;
  /** Visa groupé (triage_visas) et sa règle ; nuls pour une décision prise carte par carte. */
  liasse: string | null;
  liasseRegle: string | null;
};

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
  decision: RowDecision | null;
};

/** Les lignes de la liste, dans l'ordre reçu (`<ul>` posé par la page) ; etat : onglet du registre, null pour « Tous ». */
export function ProjectRows({ rows, today, etat = null }: { rows: ProjectRowItem[]; today: string; etat?: Etat | null }) {
  return rows.map((row) => <ProjectRow key={row.id} row={row} today={today} etat={etat} />);
}

/** Pastille de décision (decisionPastille, la même que la fiche du lieu), avec le motif de la feuille du Tri en minuscule. */
function pastilleDe(d: RowDecision, today: string): string {
  const label = REASON_OPTIONS.find((option) => option.value === d.reason)?.label;
  return decisionPastille(d, today, label ? lowerFirst(label) : null);
}

/**
 * Report échu revenu dans la file (triage_candidates, § 3.4) : sa date est passée, et sa fenêtre est encore ouverte ou c'est
 * un visa « sans personne à joindre » à sa date de repli. Approché : ni le permis relevé ni les prises de contact ne sont lus
 * ici ; une erreur ne donne au pire qu'une bande et une échéance passées, jamais de rouge.
 */
function revenuDansLaFile(p: ProjectRowItem, today: string) {
  const d = p.decision;
  if (d?.decision !== "plus_tard" || !d.snoozeUntil || d.snoozeUntil > today) return false;
  return d.liasseRegle === "sans_contact" || (p.window_end != null && p.window_end >= today);
}

/**
 * Échéance écrite sans pastille, pour un chantier décidé ou fermé (lexique) : « Enquête close le 30 oct. », « Fin d'enquête
 * le 5 nov. », « Délai d'offre passé le 30 oct. », « Délai d'offre le 12 nov. » ; null sans date.
 */
export function echeanceTexte(p: Pick<ProjectRowItem, "kind" | "inquiry_end" | "offer_deadline">, today: string): string | null {
  if (p.kind === "appel_offres") {
    if (!p.offer_deadline) return null;
    const day = zurichDate(p.offer_deadline);
    return `${day < today ? "Délai d'offre passé le" : "Délai d'offre le"} ${shortDate(day, today)}`;
  }
  if (!p.inquiry_end) return null;
  return `${p.inquiry_end < today ? "Enquête close le" : "Fin d'enquête le"} ${shortDate(p.inquiry_end, today)}`;
}

type Allure = {
  bande: BandeTon;
  /** Chantier dans la file : Cote (ordinateur) et pastille d'échéance ; sinon l'échéance en texte discret. */
  enFile: boolean;
  pastille: { texte: string; tone: "neutral" | "sorti"; biffure: boolean } | null;
};

/** Bande, échéance et pastille d'une ligne selon l'onglet du registre (§ 9.5). */
function allureDe(p: ProjectRowItem, etat: Etat | null, today: string): Allure {
  const d = p.decision;
  // Onglets sortis : la bande jaune suffit, la pastille est neutre et biffée (une colonne de pastilles jaunes crierait).
  if (etat === "ecartes") return { bande: "sorti", enFile: false, pastille: d ? { texte: pastilleDe(d, today), tone: "neutral", biffure: true } : null };
  if (etat === "fermes_sans_decision") return { bande: "sorti", enFile: false, pastille: { texte: "Fermé sans décision", tone: "neutral", biffure: true } };
  if (etat === "plus_tard" || etat === "gardes") return { bande: "aucune", enFile: false, pastille: d ? { texte: pastilleDe(d, today), tone: "neutral", biffure: false } : null };
  // « Tous » : une ligne décidée garde sa pastille (l'écarté en jaune), sans bande ni pastille d'échéance ; un report échu
  // revenu dans la file est traité comme dans « Dans la file ».
  if (etat === null && d && !revenuDansLaFile(p, today)) {
    return { bande: "aucune", enFile: false, pastille: { texte: pastilleDe(d, today), tone: d.decision === "ecarter" ? "sorti" : "neutral", biffure: false } };
  }
  // Dans la file : l'échelle du temps ; un report échu revenu dans la file garde sa pastille.
  return {
    bande: bandeDe(echeance(p.window_end, today)),
    enFile: true,
    pastille: d ? { texte: pastilleDe(d, today), tone: "neutral", biffure: false } : null,
  };
}

/**
 * Une ligne : la bande de l'échelle du temps au bord gauche, la Cote de la fenêtre en tête à l'ordinateur, le titre en lien
 * sur toute la ligne, la pastille de décision, le résumé quand le titre est officiel, la commune et l'échéance ; à droite
 * (dessous au téléphone), les entreprises concernées.
 */
function ProjectRow({ row: p, today, etat }: { row: ProjectRowItem; today: string; etat: Etat | null }) {
  const tender = p.kind === "appel_offres";
  const allure = allureDe(p, etat, today);
  // Pas de Cote sans fin publiée (enquêtes genevoises), pour une fenêtre close, ni pour un appel d'offres sans publication ;
  // au téléphone, la bande la remplace.
  const withCote = allure.enFile && p.window_end != null && p.window_end >= today && (!tender || p.published_on != null);
  const texte = allure.enFile ? null : echeanceTexte(p, today);
  return (
    // Toute la ligne ouvre la fiche (lien du titre étendu). Panneau sans en-tête : au survol, la première ligne suit l'arrondi.
    <li id={`projet-${p.rank}`} className="relative scroll-mt-24 px-5 py-4 transition-colors first:rounded-t-[15px] hover:bg-surface-2 lg:px-6">
      <Bande ton={allure.bande} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-8">
        <div className="min-w-0 flex-1 space-y-1.5">
          {withCote && (
            <Cote
              size="sm"
              start={p.published_on}
              end={p.window_end}
              endTime={tender ? p.offer_deadline : null}
              endLabel={tender ? "Délai d'offre" : "Fin d'enquête"}
              startLabel={p.canton === "GE" && !tender ? "Déposé le" : undefined}
              today={today}
              className="-mx-2 pb-0.5 max-lg:hidden"
            />
          )}
          <h2 className="text-body font-medium font-stretch-normal tracking-normal text-fg">
            <Link href={p.href} className="line-clamp-2 after:absolute after:inset-0 hover:text-accent">
              {p.heading}
            </Link>
          </h2>
          {allure.pastille && (
            <p className="flex min-w-0">
              <Badge tone={allure.pastille.tone} glyphe={allure.pastille.biffure ? "biffure" : undefined}>
                {allure.pastille.texte}
              </Badge>
            </p>
          )}
          {p.summary && <p className="line-clamp-2 text-small text-muted">{p.summary}</p>}
          <Meta className="pt-0.5">
            <MetaItem kind="place">{p.place}</MetaItem>
            <Tag kind={p.kind} />
            {allure.enFile ? (
              <ProjectDeadline offerDeadline={p.offer_deadline} inquiryEnd={p.inquiry_end} today={today} />
            ) : (
              texte && <span className="tabular-nums">{texte}</span>
            )}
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

/**
 * Échéance d'un chantier de la file : délai d'offre (appel d'offres), sinon fin d'enquête ; une fenêtre passée n'est pas une
 * alerte (texte discret, la bande dit qu'elle est sortie).
 */
function ProjectDeadline({ offerDeadline, inquiryEnd, today }: { offerDeadline: string | null; inquiryEnd: string | null; today: string }) {
  if (offerDeadline) {
    const day = zurichDate(offerDeadline);
    if (day < today) return <span className="text-muted tabular-nums">Délai d&apos;offre passé le {shortDate(day, today)}</span>;
    return <Deadline date={offerDeadline} label="Délai d'offre" passe="Délai d'offre passé" today={today} showDate />;
  }
  if (!inquiryEnd) return null;
  if (inquiryEnd < today) return <span className="text-muted tabular-nums">Enquête close le {shortDate(inquiryEnd, today)}</span>;
  return <Deadline date={inquiryEnd} label="Fin d'enquête" passe="Enquête close" today={today} showDate />;
}
