import { ChevronRight, MessagesSquare } from "lucide-react";
import type { Material } from "@/brand/material";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Panel, listClass } from "@/components/ui/panel";
import { Sceau } from "@/components/ui/sceau";
import { ScoreBadge } from "@/components/ui/score";
import { longDate, longDateTime, relativeDateTime } from "@/lib/format";
import { contactStatusBadge } from "@/app/(app)/tri/labels";
import { etatLettreParLaPoste } from "@/offers/canal";
import { CompanyActions, DraftJobsProvider, PrepareDraftButton } from "./company-actions";
import { TriageDecisionRow } from "./triage-decision";

const DRAFT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  brouillon: { label: "Brouillon", tone: "neutral" },
  // Un état prêt n'est ni un jour, ni un trou : pastille neutre.
  pret: { label: "Prêt à envoyer", tone: "neutral" },
  envoye: { label: "Envoyé", tone: "success" },
  // Brouillon mis de côté : écarté à la main, ou avec son projet au tri.
  ignore: { label: "Écarté", tone: "neutral" },
};

export type LieuCompany = {
  id: string;
  name: string;
  short: string;
  letters: string;
  material: Material;
  score: number | null;
  reason: string | null;
  draft: {
    status: string;
    updated_at: string;
    contact_id: string | null;
    kind?: string;
    channel?: string | null;
    sent_at?: string | null;
    sent_via?: string | null;
  } | null;
  /** Le brouillon de l'entreprise, avec l'origine de la fiche. */
  draftHref: string;
  /** Le chantier est gardé pour elle : sa lettre ou son offre peut se préparer (sinon, la garder d'abord). */
  garde: boolean;
};

/** Ligne d'une entreprise : sceau, nom court, pertinence et raison de l'IA, état du brouillon ; ses actions dans un menu. */
function CompanyRow({ projectId, company, today }: { projectId: string; company: LieuCompany; today: string }) {
  const { draft, score } = company;
  // Un envoi groupé (message commun) est dit comme tel sur chaque entreprise du message.
  // Une lettre par la poste : « Au courrier à poster » (prête), « Postée le … » (partie), jamais « Prêt à envoyer » ni « Envoyé ».
  const parLaPoste = draft ? etatLettreParLaPoste(draft, longDate) : null;
  const status = !draft
    ? null
    : parLaPoste
      ? parLaPoste
      : draft.status === "envoye" && draft.contact_id
          ? { label: "Envoyé (message commun)", tone: "success" as const }
          : (DRAFT_STATUS[draft.status] ?? { label: draft.status, tone: "neutral" as const });
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-5 py-4 lg:px-6">
      <Sceau letters={company.letters} material={company.material} size={20} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="min-w-0 font-medium text-fg" title={company.name}>
            {company.short}
          </span>
          {score ? <ScoreBadge score={score} showLabel={false} /> : null}
        </p>
        {score ? (
          company.reason && <p className="mt-0.5 line-clamp-2 text-small text-muted">{company.reason}</p>
        ) : (
          <p className="mt-0.5 text-small text-muted">Pas identifiée comme concernée</p>
        )}
        {draft && status && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span title={longDateTime(draft.updated_at) ?? undefined}>mis à jour {relativeDateTime(draft.updated_at, today)}</span>
          </p>
        )}
      </div>
      <CompanyActions
        projectId={projectId}
        companyId={company.id}
        shortName={company.short}
        draftHref={company.draftHref}
        hasDraft={draft !== null}
        garde={company.garde}
      />
    </li>
  );
}

/**
 * « Pour vos entreprises » (ancre #offres) : la décision du tri en tête (état lu dans TriageDecisionProvider, que la page pose
 * autour de la colonne principale), puis les entreprises concernées (pertinence ou brouillon), les autres repliées. Un seul bouton principal, dans l'en-tête : le message commun quand il est proposé (enquêtes),
 * sinon le brouillon de l'entreprise la plus concernée qui n'en a pas encore ; ce bouton et le menu de la même entreprise
 * partagent sa rédaction en cours (DraftJobsProvider). Le message commun garde aussi le chantier : tant que « Garder » est
 * dans la barre du pouce, il passe en secondaire.
 */
export function LieuEntreprises({
  projectId,
  tender,
  dossierDone,
  today,
  common,
  primary,
  listed,
  hidden,
  disabledNote,
  garderEnBarre,
}: {
  projectId: string;
  tender: boolean;
  dossierDone: boolean;
  today: string;
  /** Message commun proposé (contact nul) ou existant, et l'adresse de sa page. */
  common: { contact: { status: string; sent_at: string | null } | null; companyIds: string[]; href: string } | null;
  /** Entreprise du bouton « Préparer avec l'IA » ou « Préparer l'offre ». */
  primary: LieuCompany | null;
  listed: LieuCompany[];
  hidden: LieuCompany[];
  /** « Aussi pertinent pour des entreprises désactivées : … ». */
  disabledNote: string | null;
  /** Chantier non décidé avec « Garder » dans la barre du pouce : le message commun n'y est pas un second principal. */
  garderEnBarre: boolean;
}) {
  const badge = common?.contact ? contactStatusBadge(common.contact.status, common.contact.sent_at, today) : null;
  // Le conteneur d'action du panneau ne passe pas à la ligne : le bouton seul y va, l'état du message sous la description.
  // Une lettre par entreprise (décision du patron, 15.11.2026) : plus de nouveau message commun ; un message commun déjà créé
  // reste ouvrable tel quel.
  const action = common?.contact ? (
    <ButtonLink
      href={common.href}
      variant={common.contact.status === "envoye" || garderEnBarre ? "secondary" : "primary"}
      size="sm"
      icon={<MessagesSquare aria-hidden />}
    >
      Ouvrir le message commun
    </ButtonLink>
  ) : primary ? (
    <PrepareDraftButton projectId={projectId} companyId={primary.id} draftHref={primary.draftHref} label={tender ? "Préparer l'offre" : "Préparer avec l'IA"} />
  ) : listed.some((c) => !c.draft && !c.garde) ? (
    // Une lettre ou une offre ne naît que d'un chantier gardé pour l'entreprise (décision du patron, 15.11.2026).
    <ButtonLink href={`/chantiers/${projectId}`} variant="secondary" size="sm">
      Gardez d&apos;abord ce chantier pour cette entreprise
    </ButtonLink>
  ) : null;

  const intro = tender ? (
    <>
      L&apos;IA prépare la lettre d&apos;accompagnement, l&apos;organisation du chantier, les références, les pièces à joindre et les
      questions à poser
      {dossierDone ? (
        ", à partir de la fiche du dossier."
      ) : (
        <>
          . Pour un résultat plus précis,{" "}
          <a href="#dossier" className="font-medium text-accent hover:underline">
            déposez d&apos;abord le dossier
          </a>
          .
        </>
      )}
    </>
  ) : (
    "L'IA rédige l'e-mail et le courrier à l'architecte ou au maître d'ouvrage pour proposer vos services."
  );

  return (
    <DraftJobsProvider>
      <Panel
        id="offres"
        title="Pour vos entreprises"
        description={
          <>
            {intro}
            {badge && (
              <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                Message commun{"\u00a0"}:
                <Badge tone={badge.tone} dot={badge.dot}>
                  {badge.label}
                </Badge>
              </span>
            )}
          </>
        }
        action={action}
        flush
      >
        <ul className={listClass}>
          <TriageDecisionRow />
          {listed.map((c) => (
            <CompanyRow key={c.id} projectId={projectId} company={c} today={today} />
          ))}
        </ul>
        {hidden.length > 0 && (
          <details className="group border-t border-line">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 px-5 text-small font-medium text-fg-2 hover:text-fg lg:px-6 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
              Autres entreprises ({hidden.length})
            </summary>
            <ul className={cn(listClass, "border-t border-line")}>
              {hidden.map((c) => (
                <CompanyRow key={c.id} projectId={projectId} company={c} today={today} />
              ))}
            </ul>
          </details>
        )}
        {disabledNote && <p className="border-t border-line px-5 pt-3 pb-1 text-small text-muted lg:px-6">{disabledNote}</p>}
      </Panel>
    </DraftJobsProvider>
  );
}
