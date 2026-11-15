import { FolderOpen, Send } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getCompanyMarks } from "@/brand/company-marks";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { ScoreBadge } from "@/components/ui/score";
import { Tag } from "@/components/ui/tag";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { relativeDateTime, shortDate } from "@/lib/format";
import { withOrigin } from "@/lib/origins";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { OUTCOMES, type OutcomeCode } from "@/offers/outcomes";
import { PageHeader } from "../../page-header";
import { ContactForm } from "./contact-form";
import { FindButton } from "./find-button";
import { NotesForm } from "./notes-form";

// Provenance de l'e-mail : d'où il vient, et à quel point s'y fier ; même sûre, elle reste neutre (le vert dit le passé).
const CONFIDENCE: Record<string, { label: string; tone: BadgeTone }> = {
  haute: { label: "Site du bureau", tone: "neutral" },
  moyenne: { label: "Annuaire professionnel", tone: "neutral" },
  faible: { label: "Incertaine", tone: "warning" },
  manuel: { label: "Saisi à la main", tone: "neutral" },
};

// Mêmes teintes que les pastilles de suivi (OUTCOMES) : un devis envoyé n'est pas « à vérifier », un perdu est sorti du
// dossier, pas une erreur.
const OUTCOME_TONES: Record<OutcomeCode, BadgeTone> = {
  en_attente: "neutral",
  reponse: "accent",
  visite: "accent",
  devis: "neutral",
  gagne: "success",
  perdu: "sorti",
};

const PROJECT_LIMIT = 100;

// Ligne de liste cliquable, empilée : statut, titre, informations.
const linkRow = "flex min-w-0 flex-col gap-1.5 px-5 py-3.5 transition-colors hover:bg-surface-2 lg:px-6";

/** Le bureau, lu une fois pour le titre de l'onglet et la page (cache de React). */
const loadArchitect = cache(async (id: string) => {
  if (!UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  const { data } = await supabase.from("architect_overview").select("*").eq("id", id).maybeSingle();
  return data;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const architect = await loadArchitect((await params).id);
  return { title: architect?.name ?? "Page introuvable" };
}

export default async function ArchitectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();

  const [architect, { data: projects }, { data: sent }, marks] = await Promise.all([
    loadArchitect(id),
    supabase
      .from("projects")
      .select("id, title, description, nature, commune, canton, kind, published_on, project_analyses(summary)")
      .eq("architect_id", id)
      .order("published_on", { ascending: false, nullsFirst: false })
      .limit(PROJECT_LIMIT),
    // Historique des envois sur tous les projets du bureau.
    supabase
      .from("offer_drafts")
      .select("id, kind, sent_at, recipient_email, outcome, project_id, company_id, companies(name), projects!inner(architect_id, title, description, nature, commune, project_analyses(summary))")
      .eq("projects.architect_id", id)
      .eq("status", "envoye")
      // Message commun compté une fois, comme le compteur « Envois » de architect_overview.
      .eq("group_member", false)
      .order("sent_at", { ascending: false, nullsFirst: false })
      .limit(100),
    getCompanyMarks(),
  ]);
  if (!architect) notFound();

  const projectIds = (projects ?? []).map((p) => p.id);
  const { data: matches } = projectIds.length
    ? await supabase.from("project_matches").select("project_id, score").in("project_id", projectIds)
    : { data: [] };
  const bestScore = new Map<string, number>();
  for (const m of matches ?? []) {
    if (m.project_id && m.score != null) bestScore.set(m.project_id, Math.max(bestScore.get(m.project_id) ?? 0, m.score));
  }

  const counters: { label: string; value: number; tone?: string }[] = [
    { label: "Projets", value: architect.projects_total ?? 0 },
    { label: "Pertinents sur 90 jours", value: architect.relevant_90d ?? 0 },
    { label: "Envois", value: architect.drafts_sent ?? 0 },
    { label: "Réponses", value: architect.replies ?? 0 },
    { label: "Gagnés", value: architect.won ?? 0, tone: architect.won ? "text-success" : undefined },
  ];
  const sourceUrl = architect.email_source_url?.startsWith("http") ? architect.email_source_url : null;
  const website = architect.website?.startsWith("http") ? architect.website : null;
  const confidence = CONFIDENCE[architect.email_confidence ?? ""];

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={{ href: "/architectes", label: "Architectes" }}
        title={<span className="break-words">{architect.name}</span>}
        description={architect.address}
      />

      {/* Téléphone : coordonnées d'abord. Ordinateur : projets et historique à gauche, coordonnées à droite. */}
      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="min-w-0 space-y-6 lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:space-y-8">
          <Panel title="Coordonnées">
            <dl className="space-y-3 text-[15px]">
              <div>
                <dt className="text-small text-muted">E-mail</dt>
                <dd className="mt-0.5 break-words">
                  {architect.email ? (
                    <a href={`mailto:${architect.email}`} className="font-medium text-accent hover:underline">
                      {architect.email}
                    </a>
                  ) : (
                    <span className="text-muted">Inconnu</span>
                  )}
                </dd>
              </div>
              {architect.email && (
                <div>
                  <dt className="text-small text-muted">Provenance</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {confidence ? <Badge tone={confidence.tone}>{confidence.label}</Badge> : <span className="text-muted">Inconnue</span>}
                    {sourceUrl && (
                      <a href={sourceUrl} target="_blank" rel="noreferrer" className="text-small font-medium text-accent hover:underline">
                        Voir la page source
                      </a>
                    )}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-small text-muted">Site web</dt>
                <dd className="mt-0.5 break-words">
                  {website ? (
                    <a href={website} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                      {website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                    </a>
                  ) : (
                    <span className="text-muted">Non renseigné</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-small text-muted">Téléphone</dt>
                <dd className="mt-0.5 tabular-nums">
                  {architect.phone ? (
                    <a href={`tel:${architect.phone.replace(/[^\d+]/g, "")}`} className="text-fg hover:text-accent hover:underline">
                      {architect.phone}
                    </a>
                  ) : (
                    <span className="text-muted">Non renseigné</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-small text-muted">Dernière recherche d&apos;e-mail</dt>
                <dd className="mt-0.5 text-fg-2">
                  {architect.email_checked_at ? capitalize(relativeDateTime(architect.email_checked_at)) : "Jamais"}
                </dd>
              </div>
            </dl>
            <div className="mt-5 flex flex-wrap items-start gap-2 border-t border-line pt-5">
              <FindButton architectId={architect.id} hasEmail={Boolean(architect.email)} />
              <ContactForm architectId={architect.id} email={architect.email} website={architect.website} phone={architect.phone} />
            </div>
          </Panel>

          <Panel title="Activité">
            <dl className="space-y-2.5 text-[15px]">
              {counters.map((c) => (
                <div key={c.label} className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted">{c.label}</dt>
                  <dd className={cn("text-right font-medium tabular-nums", c.tone ?? (c.value === 0 ? "text-muted" : "text-fg"))}>
                    {formatCount(c.value)}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>

          <Panel title="Notes de l'équipe" description="Restez factuels et professionnels : ces notes sont visibles par toute l'équipe.">
            <NotesForm architectId={architect.id} notes={architect.notes} />
          </Panel>
        </div>

        <div className="min-w-0 space-y-6 lg:col-span-8 lg:col-start-1 lg:row-start-1 lg:space-y-8">
          <Panel
            title="Projets"
            description={(architect.projects_total ?? 0) > PROJECT_LIMIT ? `Les ${PROJECT_LIMIT} plus récents.` : undefined}
            flush
          >
            {projects && projects.length > 0 ? (
              <ul className={listClass}>
                {projects.map((p) => {
                  const score = bestScore.get(p.id) ?? 0;
                  return (
                    <li key={p.id}>
                      {/* Le retour de la fiche du projet mène à cet architecte, pas à la liste. */}
                      <Link href={withOrigin(`/chantiers/${p.id}`, "architecte", id)} className={linkRow}>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          {score > 0 && <ScoreBadge score={score} />}
                          <Tag kind={p.kind} />
                        </span>
                        <span className="line-clamp-2 font-medium text-fg">{displayHeading(p)}</span>
                        <Meta>
                          <MetaItem kind="place">{[p.commune, p.canton].filter(Boolean).join(", ")}</MetaItem>
                          <MetaItem kind="date">{p.published_on && `Publié le ${shortDate(p.published_on)}`}</MetaItem>
                        </Meta>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState icon={<FolderOpen aria-hidden />} title="Aucun projet relié">
                Les avis qui citent ce bureau s&apos;ajoutent ici à chaque collecte.
              </EmptyState>
            )}
          </Panel>

          <Panel title="Historique des contacts" flush>
            {sent && sent.length > 0 ? (
              <ul className={listClass}>
                {sent.map((d) => {
                  const outcome = OUTCOMES.find((o) => o.code === (d.outcome ?? "en_attente"));
                  const mark = marks.get(d.company_id);
                  return (
                    <li key={d.id}>
                      <Link
                        href={withOrigin(`/projets/${d.project_id}/offre/${d.company_id}`, "architecte", id)}
                        className={cn(linkRow, "sm:flex-row sm:items-start sm:justify-between sm:gap-4")}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="line-clamp-2 font-medium text-fg">{displayHeading(d.projects, { fallback: "Projet" })}</p>
                          <Meta>
                            <MetaItem kind="company" marks={mark ? [mark] : undefined}>{mark?.short ?? d.companies?.name}</MetaItem>
                            <MetaItem kind="date">{d.sent_at && `Envoyé le ${shortDate(d.sent_at)}`}</MetaItem>
                            <MetaItem kind="email">{d.recipient_email}</MetaItem>
                          </Meta>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                          <Tag>{d.kind === "offre" ? "Offre" : "Prise de contact"}</Tag>
                          {outcome && <Badge tone={OUTCOME_TONES[outcome.code]}>{outcome.label}</Badge>}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState icon={<Send aria-hidden />} title="Aucun envoi à ce bureau">
                Les prises de contact et offres envoyées pour ses projets apparaîtront ici.
              </EmptyState>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
