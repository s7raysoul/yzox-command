import { ChevronRight, CircleAlert, ExternalLink, FilePlus2, FolderOpen, Hourglass, MessagesSquare, Newspaper, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Analysis } from "@/analysis/prompt";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Notice } from "@/components/ui/notice";
import { Panel, listClass, rowClass } from "@/components/ui/panel";
import { ScoreBadge, SCORE_LABELS } from "@/components/ui/score";
import { Tag } from "@/components/ui/tag";
import type { FileReport } from "@/dossiers/files";
import type { DossierExtraction } from "@/dossiers/schema";
import type { EstimatePosition } from "@/estimates/positions";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime, projectHeading, relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import { CFC_LABELS, SOURCE_LABELS } from "@/lib/referentiels";
import { QUOTE_STALE_MS } from "@/quotes/limits";
import { PageHeader } from "../../page-header";
import { contactStatusBadge, joinFr, shortCompanyName } from "../../tri/labels";
import { DossierFiche } from "./dossier-fiche";
import { DossierUpload } from "./dossier-upload";
import { EstimateTable, type EstimateRow } from "./estimate-table";
import { EstimateUpload } from "./estimate-upload";
import { ProjectNotes } from "./notes";
import { GenerateButton } from "./offre/generate-button";
import { CommonMessageButton, TriageDecisionRow } from "./triage-decision";

const DRAFT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  brouillon: { label: "Brouillon", tone: "neutral" },
  pret: { label: "Prêt à envoyer", tone: "signal" },
  envoye: { label: "Envoyé", tone: "success" },
  // Brouillon mis de côté : écarté à la main, ou avec son projet au tri.
  ignore: { label: "Écarté", tone: "neutral" },
};

const CONFIDENCE_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  haute: { label: "Confiance haute", tone: "success" },
  moyenne: { label: "Confiance moyenne", tone: "neutral" },
  faible: { label: "Confiance faible", tone: "neutral" },
};

const PROCESS_TYPES: Record<string, string> = {
  open: "Procédure ouverte",
  selective: "Procédure sélective",
  invitation: "Procédure sur invitation",
  direct: "Gré à gré",
};
const YES_NO: Record<string, string> = { yes: "Oui", no: "Non" };

// Un message commun réunit 5 entreprises au plus (comme le tri).
const MAX_MESSAGE_COMPANIES = 5;

/** Statut d'un devis sur plans dans la liste de la fiche : une lecture « en cours » depuis trop longtemps a été interrompue. */
function quoteStatus(q: { status: string; created_at: string; sent_at: string | null; accepted_at: string | null }) {
  const stale = q.status === "processing" && Date.now() - Date.parse(q.created_at) > QUOTE_STALE_MS;
  if (q.status === "error" || stale) return { label: "Échec", tone: "danger" as const };
  if (q.status === "processing") return { label: "Lecture en cours", tone: "neutral" as const, dot: true };
  if (q.accepted_at) return { label: "Accepté", tone: "success" as const };
  if (q.sent_at) return { label: "Envoyé", tone: "success" as const };
  return { label: "Prêt", tone: "neutral" as const };
}

type Raw = Record<string, unknown>;

/** Lit un champ imbriqué de l'annonce simap ; les textes multilingues sont pris en français. */
function rawValue(raw: unknown, path: string): string | null {
  let value: unknown = raw;
  for (const key of path.split(".")) {
    if (value == null || typeof value !== "object") return null;
    value = (value as Raw)[key];
  }
  if (value && typeof value === "object" && "fr" in (value as Raw)) {
    const m = value as Record<string, string | null>;
    value = m.fr ?? m.de ?? m.it ?? m.en;
  }
  if (typeof value === "string") return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || null;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function clip(text: string | null, max: number) {
  return text && text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Positions du chiffrage pour le navigateur : textes raccourcis, champs utiles seulement. */
function estimateRows(positions: EstimatePosition[]): EstimateRow[] {
  return positions.map((p) => ({
    row: p.row,
    position: clip(p.position, 20),
    designation: clip(p.designation, 300) ?? "",
    context: clip(p.context, 120),
    quantity: p.quantity,
    unit: p.unit,
    itemLabel: clip(p.item_label, 120),
    unitPrice: p.unit_price,
    total: p.total,
    confidence: p.confidence,
    note: clip(p.note, 160),
    edited: p.edited === true,
  }));
}

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ chiffrage?: string }>;
}) {
  const { id } = await params;
  const { chiffrage } = await searchParams;
  const { supabase, user } = await requireUser();

  const [
    { data: project },
    { data: matches },
    { data: dossier },
    { data: companies },
    { data: drafts },
    { data: estimates },
    { data: notes },
    { data: quotes },
    { data: triage },
    { data: contact },
  ] = await Promise.all([
    supabase.from("projects").select("*, project_analyses(*)").eq("id", id).maybeSingle(),
    supabase.from("project_matches").select("company_id, score, reason").eq("project_id", id).order("score", { ascending: false }),
    supabase.from("tender_dossiers").select("*").eq("project_id", id).maybeSingle(),
    supabase.from("companies").select("id, name, is_active").order("name"),
    supabase.from("offer_drafts").select("company_id, status, updated_at, contact_id").eq("project_id", id),
    supabase.from("estimates").select("id, company_id, updated_at").eq("project_id", id).order("updated_at", { ascending: false }),
    supabase
      .from("project_notes")
      .select("id, body, created_at, author_id, profiles(full_name)")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    // Devis sur plans ouverts depuis cette fiche (bouton « Devis sur plans »), copies comprises.
    supabase
      .from("quotes")
      .select("id, company_id, number, title, status, created_at, sent_at, accepted_at, companies(name)")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    // Décision du tri (partagée par l'équipe) et message commun du chantier.
    supabase.from("project_triage").select("decision, reason, note, snooze_until, snooze_until_permit, decided_at").eq("project_id", id).maybeSingle(),
    supabase.from("project_contacts").select("id, status, sent_at, company_ids").eq("project_id", id).maybeSingle(),
  ]);
  if (!project) notFound();

  // Entreprises concernées d'abord (par pertinence), puis les autres entreprises actives.
  const matchScores = new Map((matches ?? []).map((m) => [m.company_id, m.score ?? 0]));
  const matchReasons = new Map((matches ?? []).map((m) => [m.company_id, m.reason]));
  const draftByCompany = new Map((drafts ?? []).map((d) => [d.company_id, d]));
  const offerCompanies = (companies ?? [])
    .filter((c) => c.is_active)
    .sort((a, b) => (matchScores.get(b.id) ?? 0) - (matchScores.get(a.id) ?? 0));

  const analysis = (Array.isArray(project.project_analyses) ? project.project_analyses[0] : project.project_analyses) ?? null;
  const trades = (analysis?.trades ?? []) as Analysis["trades"];
  const companyNames = new Map((companies ?? []).map((c) => [c.id, c.name]));
  const heading = projectHeading(project);
  const detail = (project.raw as Raw | null)?.detail;
  const isTender = project.kind === "appel_offres";
  const today = new Date().toISOString().slice(0, 10);
  const zurichToday = todayZurich();

  // Pertinence pour des entreprises désactivées : absentes de la liste des offres, rappelées dessous.
  const otherMatches = (matches ?? []).filter((m) => !offerCompanies.some((c) => c.id === m.company_id) && companyNames.has(m.company_id ?? ""));

  // Entreprises gardées avec le projet (« Garder », « Préparer un message commun ») : les pertinentes, dans l'ordre du tri
  // (score, puis nom) ; sans entreprise pertinente, celles qui sont seulement concernées.
  const byRelevance = (min: number, unsentOnly = false) =>
    offerCompanies
      .filter((c) => (matchScores.get(c.id) ?? 0) >= min && !(unsentOnly && draftByCompany.get(c.id)?.status === "envoye"))
      .sort((a, b) => (matchScores.get(b.id) ?? 0) - (matchScores.get(a.id) ?? 0) || a.name.localeCompare(b.name, "fr"))
      .slice(0, MAX_MESSAGE_COMPANIES);
  const relevantCompanies = byRelevance(2);
  const keepCompanies = relevantCompanies.length > 0 ? relevantCompanies : byRelevance(1);
  // Le message commun ne reprend pas une entreprise qui a déjà écrit pour ce chantier (« On y va » l'écarte aussi).
  const messageCompanies = byRelevance(2, true);
  // Message commun : proposé dès que deux entreprises pertinentes n'ont pas encore écrit, ou rappelé s'il existe déjà (enquêtes seulement).
  const activeContact = contact && contact.status !== "ignore" ? contact : null;
  // Projet écarté ou reporté : rien à préparer tant que la décision n'est pas annulée (ligne « Décision »).
  const setAside = triage?.decision === "ecarter" || triage?.decision === "plus_tard";
  const commonMessage = !isTender && (activeContact !== null || (messageCompanies.length >= 2 && !setAside));
  // Bouton principal : le message commun s'il est proposé, sinon l'entreprise la plus concernée sans brouillon.
  const primaryCompanyId =
    commonMessage || setAside ? undefined : offerCompanies.find((c) => !draftByCompany.has(c.id) && (matchScores.get(c.id) ?? 0) >= 2)?.id;
  // Enquêtes : les entreprises sans score (et sans brouillon) passent sous « Autres entreprises ».
  const listedCompanies = isTender ? offerCompanies : offerCompanies.filter((c) => (matchScores.get(c.id) ?? 0) > 0 || draftByCompany.has(c.id));
  const hiddenCompanies = offerCompanies.filter((c) => !listedCompanies.includes(c));

  // Aide au chiffrage (appels d'offres) : entreprise choisie dans l'adresse, sinon celle du dernier chiffrage, sinon la plus concernée.
  const estimateCompanyId = isTender
    ? (offerCompanies.find((c) => c.id === chiffrage) ?? offerCompanies.find((c) => c.id === estimates?.[0]?.company_id) ?? offerCompanies[0])?.id
    : undefined;
  const [priceCounts, estimate] = estimateCompanyId
    ? await Promise.all([
        Promise.all(
          offerCompanies.map(async (c) => {
            const { count } = await supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", c.id);
            return count ?? 0;
          }),
        ),
        supabase
          .from("estimates")
          .select("id, status, file_name, positions, total, truncated, error, updated_at")
          .eq("project_id", project.id)
          .eq("company_id", estimateCompanyId)
          .maybeSingle()
          .then(({ data }) => data),
      ])
    : [[], null];

  const reference = officialReference(project);
  const facts: [string, React.ReactNode][] = isTender
    ? [
        [reference?.label ?? "N° simap", reference?.value ?? null],
        ["Adjudicateur", project.contracting_authority],
        ["Adresse", [rawValue(detail, "project-info.procOfficeAddress.street"), rawValue(detail, "project-info.procOfficeAddress.city")].filter(Boolean).join(", ") || null],
        ["Téléphone", rawValue(detail, "project-info.procOfficeAddress.phone")],
        ["E-mail", project.contact_email],
        ["Procédure", PROCESS_TYPES[rawValue(detail, "procurement.processType") ?? ""] ?? null],
        ["Code CPV", project.nature],
        ["Délai de remise des offres", formatDateTime(project.offer_deadline)],
        ["Sous-traitance", YES_NO[rawValue(detail, "terms.subContractorAllowed") ?? ""] ?? null],
        ["Remarque sous-traitance", rawValue(detail, "terms.subContractorNote")],
        ["Consortium", YES_NO[rawValue(detail, "terms.consortiumAllowed") ?? ""] ?? null],
        ["Variantes", YES_NO[rawValue(detail, "procurement.variants") ?? ""] ?? null],
        ["Offres partielles", YES_NO[rawValue(detail, "procurement.partialOffers") ?? ""] ?? null],
        ["Remise de l'offre", rawValue(detail, "project-info.offerSpecificNote")],
        ["Voies de recours", rawValue(detail, "terms.remediesNotice")],
      ]
    : [
        [reference?.label ?? "N° de dossier", reference?.value ?? null],
        ["N° FAO (dossier communal)", project.source === "vd_camac" ? vaudFaoNumber(project.raw) : null],
        ["Commune", project.commune],
        ["Adresse", project.address],
        ["Parcelle", project.parcel],
        ["Nature", project.nature],
        ["Requérant", project.applicant],
        ["Propriétaire", project.owner],
        [
          "Architecte / auteur des plans",
          project.architect && project.architect_id ? (
            <Link href={`/architectes/${project.architect_id}`} className="font-medium text-accent hover:underline">
              {project.architect}
            </Link>
          ) : (
            project.architect
          ),
        ],
        ["Adresse de l'architecte", project.architect_contact],
        ["Enquête publique", project.inquiry_start ? `du ${formatDate(project.inquiry_start)} au ${formatDate(project.inquiry_end) ?? "?"}` : null],
      ];

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={{ href: "/projets", label: "Projets" }}
        title={heading}
        description={
          // Éléments en ligne seulement : la description de l'en-tête est un paragraphe.
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small">
            <Tag kind={project.kind} />
            <MetaItem kind="place">{[project.commune, project.canton].filter(Boolean).join(", ")}</MetaItem>
            <MetaItem kind="reference">{reference && `${reference.label} ${reference.value}`}</MetaItem>
            <MetaItem kind="date">{project.published_on && `Publié le ${shortDate(project.published_on, zurichToday)}`}</MetaItem>
            <MetaItem icon={<Newspaper aria-hidden />} title="Source de la publication">
              {SOURCE_LABELS[project.source]}
            </MetaItem>
            <HeaderDeadline offerDeadline={project.offer_deadline} inquiryEnd={project.inquiry_end} today={zurichToday} />
          </span>
        }
        actions={
          <>
            <ButtonLink href={`/devis/nouveau?projet=${project.id}`} icon={<FilePlus2 aria-hidden />}>
              Devis sur plans
            </ButtonLink>
            {project.official_url && (
              <a href={project.official_url} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary" })}>
                <ExternalLink aria-hidden />
                Source officielle
                <span className="sr-only">(nouvel onglet)</span>
              </a>
            )}
          </>
        }
      />

      {/* Deux colonnes dès 1280 px : en dessous, la colonne principale serait trop étroite à côté du menu. */}
      <div className="grid items-start gap-6 xl:grid-cols-12 xl:gap-8">
        <div className="min-w-0 space-y-6 xl:col-span-8 xl:space-y-8">
          <Panel
            id="offres"
            title={isTender ? "Préparer une offre" : "Prendre contact"}
            description={
              isTender ? (
                <>
                  L&apos;IA prépare la lettre d&apos;accompagnement, l&apos;organisation du chantier, les références, les pièces à joindre et
                  les questions à poser
                  {dossier?.status === "done" ? (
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
              )
            }
            flush
          >
            <ul className={listClass}>
              <TriageDecisionRow
                projectId={project.id}
                decision={
                  triage
                    ? {
                        decision: triage.decision,
                        reason: triage.reason,
                        note: triage.note,
                        snoozeUntil: triage.snooze_until,
                        snoozePermit: triage.snooze_until_permit,
                        decidedAt: triage.decided_at,
                      }
                    : null
                }
                companyIds={keepCompanies.map((c) => c.id)}
                tender={isTender}
                permit={project.source === "vd_camac" && !isTender}
                inquiryEnd={isTender ? null : project.inquiry_end}
                today={zurichToday}
              />
              {commonMessage && (
                <CommonMessageRow
                  projectId={project.id}
                  contact={activeContact}
                  companies={activeContact ? activeContact.company_ids.flatMap((companyId) => companyNames.get(companyId) ?? []) : messageCompanies.map((c) => c.name)}
                  companyIds={messageCompanies.map((c) => c.id)}
                  today={zurichToday}
                />
              )}
              {listedCompanies.map((c) => (
                <CompanyRow
                  key={c.id}
                  projectId={project.id}
                  company={c}
                  score={matchScores.get(c.id)}
                  reason={matchReasons.get(c.id)}
                  draft={draftByCompany.get(c.id)}
                  primary={c.id === primaryCompanyId}
                  today={zurichToday}
                />
              ))}
            </ul>
            {hiddenCompanies.length > 0 && (
              <details className="group border-t border-line">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 px-5 text-small font-medium text-fg-2 hover:text-fg lg:px-6 [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
                  Autres entreprises ({hiddenCompanies.length})
                </summary>
                <ul className={cn(listClass, "border-t border-line")}>
                  {hiddenCompanies.map((c) => (
                    <CompanyRow
                      key={c.id}
                      projectId={project.id}
                      company={c}
                      score={matchScores.get(c.id)}
                      reason={matchReasons.get(c.id)}
                      draft={draftByCompany.get(c.id)}
                      primary={false}
                      today={zurichToday}
                    />
                  ))}
                </ul>
              </details>
            )}
            {otherMatches.length > 0 && (
              <p className="border-t border-line px-5 pt-3 pb-1 text-small text-muted lg:px-6">
                Aussi pertinent pour des entreprises désactivées :{" "}
                {otherMatches.map((m) => `${companyNames.get(m.company_id ?? "")} (${SCORE_LABELS[m.score ?? 1]?.toLowerCase()})`).join(", ")}.
              </p>
            )}
          </Panel>

          {quotes && quotes.length > 0 && (
            <Panel title="Devis sur plans" description="Devis établis depuis ce projet." flush>
              <ul className={cn(listClass, "border-t border-line")}>
                {quotes.map((q) => {
                  const status = quoteStatus(q);
                  return (
                    <li key={q.id}>
                      <Link href={`/entreprises/${q.company_id}/devis/${q.id}`} className={rowClass}>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                            <p className="min-w-0 font-medium break-words text-fg">{q.companies?.name ?? companyNames.get(q.company_id)}</p>
                            <Badge tone={status.tone} dot={status.dot}>
                              {status.label}
                            </Badge>
                          </div>
                          <Meta className="mt-1">
                            <MetaItem kind="reference">N° {q.number}</MetaItem>
                            <MetaItem kind="date">Créé le {shortDate(q.created_at, zurichToday)}</MetaItem>
                          </Meta>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}

          <Panel title={isTender ? "Annonce publique" : "Avis d'enquête"}>
            <div className="space-y-5">
              {project.description && <p className="max-w-[72ch] whitespace-pre-line text-fg-2">{project.description}</p>}
              <dl className="grid gap-x-6 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-y-3">
                {facts
                  .filter(([, value]) => value)
                  .map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt className="text-small text-muted sm:text-body">{label}</dt>
                      <dd className="mb-3 min-w-0 break-words text-fg tabular-nums sm:mb-0">{value}</dd>
                    </div>
                  ))}
              </dl>
            </div>
          </Panel>
        </div>

        <aside className="min-w-0 xl:col-span-4">
          <Panel title="Analyse IA">
            <div className="space-y-5">
              {analysis?.summary ? <p className="text-fg-2">{analysis.summary}</p> : <p className="text-muted">Pas encore analysé.</p>}
              {trades.length > 0 && (
                <div>
                  <h3 className="text-small font-medium font-stretch-normal tracking-normal text-fg-2">Métiers concernés</h3>
                  <ul className="mt-2 divide-y divide-line">
                    {trades.map((t) => {
                      const confidence = CONFIDENCE_LABELS[t.confidence] ?? { label: `Confiance ${t.confidence}`, tone: "neutral" as const };
                      return (
                        <li key={t.cfc} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                            <span className="font-medium text-fg">{CFC_LABELS[t.cfc] ?? `CFC ${t.cfc}`}</span>
                            <Badge tone={confidence.tone}>{confidence.label}</Badge>
                          </div>
                          {t.reason && <p className="mt-0.5 text-small text-muted">{t.reason}</p>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          </Panel>
        </aside>
      </div>

      {isTender && (
        <Panel
          id="dossier"
          title="Dossier d'appel d'offres"
          description={
            dossier?.status === "done"
              ? `Fiche établie par l'IA ${relativeDateTime(dossier.updated_at, zurichToday)}. Vérifiez les points décisifs dans les documents.`
              : "L'IA lit le dossier complet et en fait une fiche : dates, critères, pièces à fournir, points d'attention."
          }
        >
          {dossier?.status === "done" && dossier.extraction ? (
            <div className="space-y-6">
              <DossierFiche
                fiche={dossier.extraction as unknown as DossierExtraction}
                files={(dossier.files ?? []) as unknown as FileReport[]}
                today={today}
              />
              <div className="border-t border-line pt-5">
                <DossierUpload projectId={project.id} replace />
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {dossier?.status === "processing" && (
                <Notice icon={<Hourglass aria-hidden />}>
                  Lecture du dossier en cours, commencée {relativeDateTime(dossier.updated_at, zurichToday)}. Rechargez la page dans un moment.
                </Notice>
              )}
              {dossier?.status === "error" && (
                <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
                  Échec de la lecture : {dossier.error}
                </Notice>
              )}
              <ol className="space-y-3">
                <Step number={1}>
                  Ouvrez l&apos;appel d&apos;offres sur{" "}
                  {project.official_url ? (
                    <a href={project.official_url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                      simap.ch
                    </a>
                  ) : (
                    "simap.ch"
                  )}
                  , connecté à votre compte, et téléchargez le dossier.
                </Step>
                <Step number={2}>Déposez le fichier ZIP (ou les PDF) ci-dessous : l&apos;IA lit tout et remplit la fiche.</Step>
              </ol>
              <DossierUpload projectId={project.id} />
            </div>
          )}
        </Panel>
      )}

      {isTender && estimateCompanyId && (
        <Panel
          id="chiffrage"
          title="Aide au chiffrage"
          description="Déposez la série de prix de l'appel d'offres : l'IA retrouve chaque position dans la bibliothèque de prix de l'entreprise. Elle n'invente aucun prix : une position sans équivalent reste à chiffrer."
        >
          <div className="space-y-6">
            <EstimateUpload
              projectId={project.id}
              companies={offerCompanies.map((c, i) => ({ id: c.id, name: c.name, priceCount: priceCounts[i] ?? 0 }))}
              selectedId={estimateCompanyId}
            />
            {estimate && (
              <div className="space-y-4 border-t border-line pt-5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-small text-muted">
                  <MetaItem kind="reference">{estimate.file_name}</MetaItem>
                  <MetaItem kind="date">
                    {estimate.status === "done" ? "Chiffré" : "Déposé"} {relativeDateTime(estimate.updated_at, zurichToday)}
                  </MetaItem>
                </div>
                {estimate.truncated && (
                  <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
                    Fichier tronqué : une partie des positions n&apos;a pas été rapprochée.
                  </Notice>
                )}
                {estimate.status === "done" && (
                  <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
                    Prix indicatifs tirés de votre bibliothèque : à valider par l&apos;entreprise avant toute offre.
                  </Notice>
                )}
                {estimate.status === "processing" && (
                  <Notice icon={<Hourglass aria-hidden />}>Rapprochement en cours. Rechargez la page dans un moment.</Notice>
                )}
                {estimate.status === "error" && (
                  <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
                    Échec du chiffrage : {estimate.error}
                  </Notice>
                )}
                {estimate.status === "done" && (
                  <EstimateTable
                    estimateId={estimate.id}
                    updatedAt={estimate.updated_at}
                    total={estimate.total}
                    rows={estimateRows((estimate.positions ?? []) as unknown as EstimatePosition[])}
                  />
                )}
              </div>
            )}
          </div>
        </Panel>
      )}

      <ProjectNotes projectId={project.id} notes={notes ?? []} userId={user.id} />
    </div>
  );
}

type DraftSummary = { status: string; updated_at: string; contact_id: string | null };

/** Ligne d'une entreprise : pertinence, brouillon éventuel, et « Ouvrir le brouillon » ou « Préparer avec l'IA ». */
function CompanyRow({
  projectId,
  company,
  score,
  reason,
  draft,
  primary,
  today,
}: {
  projectId: string;
  company: { id: string; name: string };
  score: number | null | undefined;
  reason: string | null | undefined;
  draft: DraftSummary | undefined;
  primary: boolean;
  today: string;
}) {
  // Un envoi groupé (message commun) est dit comme tel sur chaque entreprise du message.
  const status = !draft
    ? null
    : draft.status === "envoye" && draft.contact_id
      ? { label: "Envoyé (message commun)", tone: "success" as const }
      : (DRAFT_STATUS[draft.status] ?? { label: draft.status, tone: "neutral" as const });
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:px-6">
      <div className="min-w-0">
        <p className="font-medium text-fg">{company.name}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small">
          {score ? <ScoreBadge score={score} /> : <span className="text-muted">Pas identifiée comme concernée</span>}
          {score && reason ? <span className="min-w-0 text-muted">{reason}</span> : null}
        </div>
        {draft && status && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span title={formatDateTime(draft.updated_at) ?? undefined}>mis à jour {relativeDateTime(draft.updated_at, today)}</span>
          </p>
        )}
      </div>
      {draft ? (
        <ButtonLink href={`/projets/${projectId}/offre/${company.id}`} size="sm" icon={<FolderOpen aria-hidden />}>
          Ouvrir le brouillon
        </ButtonLink>
      ) : (
        <GenerateButton projectId={projectId} companyId={company.id} label="Préparer avec l'IA" size="sm" variant={primary ? "primary" : "secondary"} align="end" />
      )}
    </li>
  );
}

/**
 * Ligne « Message commun » : un seul message au nom des entreprises pertinentes, préparé d'un clic (le projet est gardé),
 * ou ouvert s'il existe déjà, avec son état.
 */
function CommonMessageRow({
  projectId,
  contact,
  companies,
  companyIds,
  today,
}: {
  projectId: string;
  contact: { status: string; sent_at: string | null } | null;
  companies: string[];
  companyIds: string[];
  today: string;
}) {
  const badge = contact ? contactStatusBadge(contact.status, contact.sent_at, today) : null;
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:px-6">
      <div className="min-w-0">
        <p className="font-medium text-fg">Message commun</p>
        <p className="mt-1 text-small text-muted">
          {/* Noms courts : « FS Chauffage et Sanitaire » brouillerait l'énumération. */}
          {companies.length > 0 ? `Un seul message au nom de ${joinFr(companies.map(shortCompanyName))}.` : "Un seul message pour les entreprises concernées."}
        </p>
        {badge && (
          <Badge tone={badge.tone} dot={badge.dot} className="mt-2">
            {badge.label}
          </Badge>
        )}
      </div>
      {contact ? (
        <ButtonLink
          href={`/projets/${projectId}/contact`}
          variant={contact.status === "envoye" ? "secondary" : "primary"}
          size="sm"
          icon={<MessagesSquare aria-hidden />}
        >
          Ouvrir le message commun
        </ButtonLink>
      ) : (
        <CommonMessageButton projectId={projectId} companyIds={companyIds} />
      )}
    </li>
  );
}

/**
 * Échéance de l'en-tête : pastille d'urgence et date exacte. Délai d'offre d'abord, sinon fin d'enquête ;
 * une enquête close est dite simplement.
 */
function HeaderDeadline({ offerDeadline, inquiryEnd, today }: { offerDeadline: string | null; inquiryEnd: string | null; today: string }) {
  if (offerDeadline) return <Deadline date={offerDeadline} label="Délai d'offre" today={today} showDate />;
  if (!inquiryEnd) return null;
  if (inquiryEnd < today) return <span className="tabular-nums">Enquête close le {shortDate(inquiryEnd, today)}</span>;
  return <Deadline date={inquiryEnd} label="Fin d'enquête" today={today} showDate />;
}

/** Étape numérotée (mode d'emploi court). */
function Step({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-fg-2">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-micro font-semibold text-fg-2 tabular-nums ring-1 ring-line ring-inset">
        {number}
      </span>
      <span className="min-w-0 pt-px">{children}</span>
    </li>
  );
}
