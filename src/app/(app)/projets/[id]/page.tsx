import Link from "next/link";
import { notFound } from "next/navigation";
import type { Analysis } from "@/analysis/prompt";
import type { FileReport } from "@/dossiers/files";
import type { DossierExtraction } from "@/dossiers/schema";
import type { EstimatePosition } from "@/estimates/positions";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import { CFC_LABELS, SOURCE_SHORT_LABELS } from "@/lib/referentiels";
import { DossierFiche } from "./dossier-fiche";
import { DossierUpload } from "./dossier-upload";
import { EstimateTable, type EstimateRow } from "./estimate-table";
import { EstimateUpload } from "./estimate-upload";
import { ProjectNotes } from "./notes";
import { GenerateButton } from "./offre/generate-button";

const DRAFT_STATUS: Record<string, string> = { brouillon: "Brouillon", pret: "Prêt à envoyer", envoye: "Envoyé" };

const SCORE_LABELS: Record<number, string> = { 3: "Très pertinent", 2: "Pertinent", 1: "Possible" };
const PROCESS_TYPES: Record<string, string> = {
  open: "Procédure ouverte",
  selective: "Procédure sélective",
  invitation: "Procédure sur invitation",
  direct: "Gré à gré",
};
const YES_NO: Record<string, string> = { yes: "Oui", no: "Non" };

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

  const [{ data: project }, { data: matches }, { data: dossier }, { data: companies }, { data: drafts }, { data: estimates }, { data: notes }] = await Promise.all([
    supabase.from("projects").select("*, project_analyses(*)").eq("id", id).maybeSingle(),
    supabase.from("project_matches").select("company_id, score, reason").eq("project_id", id).order("score", { ascending: false }),
    supabase.from("tender_dossiers").select("*").eq("project_id", id).maybeSingle(),
    supabase.from("companies").select("id, name, is_active").order("name"),
    supabase.from("offer_drafts").select("company_id, status, updated_at").eq("project_id", id),
    supabase.from("estimates").select("id, company_id, updated_at").eq("project_id", id).order("updated_at", { ascending: false }),
    supabase
      .from("project_notes")
      .select("id, body, created_at, author_id, profiles(full_name)")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (!project) notFound();

  // Entreprises concernées d'abord (par pertinence), puis les autres entreprises actives.
  const matchScores = new Map((matches ?? []).map((m) => [m.company_id, m.score ?? 0]));
  const draftByCompany = new Map((drafts ?? []).map((d) => [d.company_id, d]));
  const offerCompanies = (companies ?? [])
    .filter((c) => c.is_active)
    .sort((a, b) => (matchScores.get(b.id) ?? 0) - (matchScores.get(a.id) ?? 0));

  const analysis = (Array.isArray(project.project_analyses) ? project.project_analyses[0] : project.project_analyses) ?? null;
  const trades = (analysis?.trades ?? []) as Analysis["trades"];
  const companyNames = new Map((companies ?? []).map((c) => [c.id, c.name]));
  const heading = project.title ?? analysis?.summary ?? project.description ?? project.nature ?? "Projet sans titre";
  const detail = (project.raw as Raw | null)?.detail;
  const isTender = project.kind === "appel_offres";
  const today = new Date().toISOString().slice(0, 10);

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
    <div className="space-y-6">
      <Link href="/projets" className="text-sm font-medium text-accent hover:underline">
        ← Tous les projets
      </Link>

      <header className="space-y-2">
        <p className="text-sm text-muted">
          {[project.commune, project.canton, isTender ? "Appel d'offres" : "Mise à l'enquête", SOURCE_SHORT_LABELS[project.source]]
            .filter(Boolean)
            .join(" · ")}
          {project.published_on && ` · publié le ${formatDate(project.published_on)}`}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {project.offer_deadline && (
            <span className="font-medium">Offres jusqu&apos;au {formatDateTime(project.offer_deadline)}</span>
          )}
          {!project.offer_deadline && project.inquiry_end && <span>Fin d&apos;enquête le {formatDate(project.inquiry_end)}</span>}
          {project.official_url && (
            <a href={project.official_url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
              Source officielle
            </a>
          )}
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="space-y-4 rounded-2xl border border-line bg-surface p-5 lg:col-span-2">
          <h2 className="font-semibold">{isTender ? "Annonce publique" : "Avis d'enquête"}</h2>
          {project.description && <p className="whitespace-pre-line text-sm leading-relaxed text-fg-2">{project.description}</p>}
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            {facts
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted">{label}</dt>
                  <dd className="text-fg">{value}</dd>
                </div>
              ))}
          </dl>
        </section>

        <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-semibold">Analyse IA</h2>
          {analysis?.summary ? <p className="text-sm text-fg-2">{analysis.summary}</p> : <p className="text-sm text-muted">Pas encore analysé.</p>}
          {trades.length > 0 && (
            <ul className="space-y-1 text-sm">
              {trades.map((t) => (
                <li key={t.cfc}>
                  <span className="font-medium">{CFC_LABELS[t.cfc] ?? `CFC ${t.cfc}`}</span>
                  <span className="text-muted"> · {t.confidence} · {t.reason}</span>
                </li>
              ))}
            </ul>
          )}
          {matches && matches.length > 0 && (
            <div className="space-y-1 border-t border-line pt-3 text-sm">
              <p className="font-medium">Pertinent pour</p>
              {matches.map((m) => (
                <p key={m.company_id}>
                  {companyNames.get(m.company_id ?? "")}{" "}
                  <span className="text-muted">· {SCORE_LABELS[m.score ?? 1]}</span>
                </p>
              ))}
            </div>
          )}
        </section>
      </div>

      {isTender && (
        <section id="dossier" className="scroll-mt-24 space-y-4 rounded-2xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Dossier d&apos;appel d&apos;offres</h2>
            {dossier?.status === "done" && (
              <p className="text-xs text-muted">Fiche établie par l&apos;IA le {formatDateTime(dossier.updated_at)} — à vérifier dans les documents pour les points décisifs.</p>
            )}
          </div>

          {dossier?.status === "done" && dossier.extraction ? (
            <>
              <DossierFiche
                fiche={dossier.extraction as unknown as DossierExtraction}
                files={(dossier.files ?? []) as unknown as FileReport[]}
                today={today}
              />
              <div className="border-t border-line pt-4">
                <DossierUpload projectId={project.id} replace />
              </div>
            </>
          ) : (
            <>
              {dossier?.status === "processing" && (
                <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">
                  Lecture du dossier en cours depuis le {formatDateTime(dossier.updated_at)}. Rechargez la page dans un moment.
                </p>
              )}
              {dossier?.status === "error" && (
                <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">Échec de la lecture : {dossier.error}</p>
              )}
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                <li>
                  Ouvrez l&apos;appel d&apos;offres sur{" "}
                  {project.official_url ? (
                    <a href={project.official_url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                      simap.ch
                    </a>
                  ) : (
                    "simap.ch"
                  )}
                  , connecté à votre compte, et téléchargez le dossier.
                </li>
                <li>Déposez le fichier ZIP (ou les PDF) ci-dessous : l&apos;IA lit tout et remplit la fiche.</li>
              </ol>
              <DossierUpload projectId={project.id} />
            </>
          )}
        </section>
      )}

      {isTender && estimateCompanyId && (
        <section id="chiffrage" className="min-w-0 scroll-mt-24 space-y-4 rounded-2xl border border-line bg-surface p-5">
          <div>
            <h2 className="font-semibold">Aide au chiffrage</h2>
            <p className="mt-1 text-sm text-muted">
              Déposez la série de prix de l&apos;appel d&apos;offres : l&apos;IA retrouve chaque position dans la bibliothèque de prix de
              l&apos;entreprise. Elle n&apos;invente aucun prix : une position sans équivalent reste à chiffrer.
            </p>
          </div>
          <EstimateUpload
            projectId={project.id}
            companies={offerCompanies.map((c, i) => ({ id: c.id, name: c.name, priceCount: priceCounts[i] ?? 0 }))}
            selectedId={estimateCompanyId}
          />
          {estimate && (
            <div className="space-y-3 border-t border-line pt-4">
              {estimate.status === "done" && (
                <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm font-medium text-warning">
                  Prix indicatifs tirés de votre bibliothèque : à valider par l&apos;entreprise avant toute offre.
                </p>
              )}
              <p className="text-xs text-muted">
                {estimate.file_name ? `${estimate.file_name} · ` : ""}
                {estimate.status === "done" ? "chiffrage du" : "dépôt du"} {formatDateTime(estimate.updated_at)}
                {estimate.truncated && " · fichier tronqué : une partie des positions n'a pas été rapprochée"}
              </p>
              {estimate.status === "processing" && (
                <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">
                  Rapprochement en cours. Rechargez la page dans un moment.
                </p>
              )}
              {estimate.status === "error" && (
                <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">Échec du chiffrage : {estimate.error}</p>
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
        </section>
      )}

      <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
        <div>
          <h2 className="font-semibold">{isTender ? "Préparer une offre" : "Prendre contact"}</h2>
          <p className="mt-1 text-sm text-muted">
            {isTender
              ? `L'IA prépare la lettre d'accompagnement, l'organisation du chantier, les références, les pièces à joindre et les questions à poser${dossier?.status === "done" ? ", à partir de la fiche du dossier" : " (déposez d'abord le dossier pour un résultat plus précis)"}.`
              : "L'IA rédige l'e-mail et le courrier à l'architecte ou au maître d'ouvrage pour proposer vos services."}
          </p>
        </div>
        <ul className="divide-y divide-line">
          {offerCompanies.map((c) => {
            const draft = draftByCompany.get(c.id);
            const score = matchScores.get(c.id);
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{c.name}</p>
                  <p className="text-xs text-muted">
                    {score ? SCORE_LABELS[score] : "Pas identifiée comme concernée"}
                    {draft && ` · ${DRAFT_STATUS[draft.status] ?? draft.status} (${formatDateTime(draft.updated_at)})`}
                  </p>
                </div>
                {draft ? (
                  <Link
                    href={`/projets/${project.id}/offre/${c.id}`}
                    className="rounded-lg border border-line-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-2"
                  >
                    Ouvrir le brouillon
                  </Link>
                ) : (
                  <GenerateButton projectId={project.id} companyId={c.id} label="Préparer avec l'IA" />
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <ProjectNotes projectId={project.id} notes={notes ?? []} userId={user.id} />
    </div>
  );
}
