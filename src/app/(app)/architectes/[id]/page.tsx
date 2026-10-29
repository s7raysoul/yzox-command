import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { OUTCOMES } from "@/offers/outcomes";
import { PageHeader } from "../../page-header";
import { ContactForm } from "./contact-form";
import { FindButton } from "./find-button";
import { NotesForm } from "./notes-form";

const SCORE_LABELS: Record<number, { label: string; className: string }> = {
  3: { label: "Très pertinent", className: "bg-success text-on-solid" },
  2: { label: "Pertinent", className: "bg-success-soft text-success" },
  1: { label: "Possible", className: "bg-surface-2 text-muted" },
};

const CONFIDENCE_LABELS: Record<string, string> = {
  haute: "site du bureau",
  moyenne: "annuaire professionnel",
  faible: "incertaine",
  manuel: "saisi à la main",
};

const PROJECT_LIMIT = 100;

export default async function ArchitectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();

  const [{ data: architect }, { data: projects }, { data: sent }] = await Promise.all([
    supabase.from("architect_overview").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("projects")
      .select("id, title, description, nature, commune, canton, kind, published_on")
      .eq("architect_id", id)
      .order("published_on", { ascending: false, nullsFirst: false })
      .limit(PROJECT_LIMIT),
    // Historique des envois sur tous les projets du bureau.
    supabase
      .from("offer_drafts")
      .select("id, kind, sent_at, recipient_email, outcome, project_id, company_id, companies(name), projects!inner(architect_id, title, description, commune)")
      .eq("projects.architect_id", id)
      .eq("status", "envoye")
      .order("sent_at", { ascending: false, nullsFirst: false })
      .limit(100),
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

  const counters: [string, number][] = [
    ["Projets", architect.projects_total ?? 0],
    ["Pertinents (90 j)", architect.relevant_90d ?? 0],
    ["Envois", architect.drafts_sent ?? 0],
    ["Réponses", architect.replies ?? 0],
    ["Gagnés", architect.won ?? 0],
  ];
  const sourceUrl = architect.email_source_url?.startsWith("http") ? architect.email_source_url : null;
  const website = architect.website?.startsWith("http") ? architect.website : null;

  return (
    <div className="space-y-6">
      <Link href="/architectes" className="text-sm font-medium text-accent hover:underline">
        ← Tous les architectes
      </Link>

      <PageHeader eyebrow="Architecte" title={<span className="break-words">{architect.name}</span>} description={architect.address} />

      <dl className="grid grid-cols-3 gap-3 sm:grid-cols-5">
        {counters.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-2xl border border-line bg-surface px-4 py-3">
            <dt className="truncate text-xs font-medium text-muted">{label}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="min-w-0 space-y-4 rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-semibold">Coordonnées</h2>
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-muted">E-mail</dt>
              <dd className="break-words">
                {architect.email ? (
                  <a href={`mailto:${architect.email}`} className="font-medium text-accent hover:underline">
                    {architect.email}
                  </a>
                ) : (
                  <span className="text-faint">inconnu</span>
                )}
              </dd>
            </div>
            {architect.email && (
              <div>
                <dt className="text-muted">Provenance</dt>
                <dd className="break-words text-fg-2">
                  {CONFIDENCE_LABELS[architect.email_confidence ?? ""] ?? "—"}
                  {sourceUrl && (
                    <>
                      {" · "}
                      <a href={sourceUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                        page source
                      </a>
                    </>
                  )}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-muted">Site web</dt>
              <dd className="break-words">
                {website ? (
                  <a href={website} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                    {website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                  </a>
                ) : (
                  <span className="text-faint">—</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Téléphone</dt>
              <dd>
                {architect.phone ? (
                  <a href={`tel:${architect.phone.replace(/[^\d+]/g, "")}`} className="hover:text-accent hover:underline">
                    {architect.phone}
                  </a>
                ) : (
                  <span className="text-faint">—</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Dernière recherche</dt>
              <dd className="text-fg-2">{formatDateTime(architect.email_checked_at) ?? "jamais"}</dd>
            </div>
          </dl>
          <FindButton architectId={architect.id} hasEmail={Boolean(architect.email)} />
          <ContactForm architectId={architect.id} email={architect.email} website={architect.website} phone={architect.phone} />
        </section>

        <section className="min-w-0 space-y-3 rounded-2xl border border-line bg-surface p-5 lg:col-span-2">
          <div>
            <h2 className="font-semibold">Notes de l&apos;équipe</h2>
            <p className="mt-1 text-sm text-muted">Restez factuels et professionnels : ces notes sont visibles par toute l&apos;équipe.</p>
          </div>
          <NotesForm architectId={architect.id} notes={architect.notes} />
        </section>
      </div>

      <section className="min-w-0 rounded-2xl border border-line bg-surface">
        <h2 className="border-b border-line px-5 py-3 font-semibold">
          Projets{(architect.projects_total ?? 0) > PROJECT_LIMIT && <span className="font-normal text-muted"> · les {PROJECT_LIMIT} plus récents</span>}
        </h2>
        {projects && projects.length > 0 ? (
          <ul className="divide-y divide-line">
            {projects.map((p) => {
              const score = SCORE_LABELS[bestScore.get(p.id) ?? 0];
              return (
                <li key={p.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <Link href={`/projets/${p.id}`} className="line-clamp-2 text-sm font-medium hover:text-accent hover:underline">
                      {p.title ?? p.description ?? p.nature ?? "Projet sans titre"}
                    </Link>
                    <p className="truncate text-xs text-muted">
                      {[p.commune, p.canton, formatDate(p.published_on)].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {score && <span className={`shrink-0 self-start rounded-full px-2 py-0.5 text-xs font-medium ${score.className}`}>{score.label}</span>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-muted">Aucun projet relié.</p>
        )}
      </section>

      <section className="min-w-0 rounded-2xl border border-line bg-surface">
        <h2 className="border-b border-line px-5 py-3 font-semibold">Historique des contacts</h2>
        {sent && sent.length > 0 ? (
          <ul className="divide-y divide-line">
            {sent.map((d) => {
              const outcome = OUTCOMES.find((o) => o.code === (d.outcome ?? "en_attente"));
              return (
                <li key={d.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <Link
                      href={`/projets/${d.project_id}/offre/${d.company_id}`}
                      className="line-clamp-2 text-sm font-medium hover:text-accent hover:underline"
                    >
                      {d.projects.title ?? d.projects.description ?? "Projet"}
                    </Link>
                    <p className="truncate text-xs text-muted">
                      {[d.companies?.name, d.kind === "offre" ? "Offre" : "Prise de contact", formatDate(d.sent_at), d.recipient_email]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {outcome && (
                    <span className={`shrink-0 self-start rounded-full px-2 py-0.5 text-xs font-medium ${outcome.className}`}>{outcome.label}</span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-muted">Aucun envoi à ce bureau pour le moment.</p>
        )}
      </section>
    </div>
  );
}
