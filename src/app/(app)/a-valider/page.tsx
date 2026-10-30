import Link from "next/link";
import { FOLLOWUP_DAYS } from "@/followups/config";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import { companiesWithMail } from "@/mail/send";
import type { OfferContent } from "@/offers/draft";
import { signatureBlock } from "@/offers/emails";
import { memberOptions } from "@/team/members";
import { displayName } from "@/team/rules";
import { AssignSelect } from "../assign-select";
import { PageHeader } from "../page-header";
import { DraftActions } from "./draft-actions";
import { FollowUpItem } from "./followup-item";
import { FollowUpsButton } from "./followups-button";
import { PrepareButton } from "./prepare-button";

function daysSince(value: string | null | undefined) {
  return value ? Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 86_400_000)) : null;
}

/** Motif de la relance, affiché en pastille. */
function reasonBadge(reason: string, sentAt: string | null | undefined, decisionOn: string | null | undefined) {
  if (reason === "permis_delivre") {
    const label = decisionOn ? `Permis délivré le ${formatDate(decisionOn)}` : "Permis délivré";
    return { label, className: "bg-success-soft text-success" };
  }
  const days = daysSince(sentAt);
  const label = days === null ? "Sans réponse" : `Sans réponse depuis ${days} jour${days > 1 ? "s" : ""}`;
  return { label, className: "bg-warning-soft text-warning" };
}

function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-full border px-3 py-1 text-sm ${
        active ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-fg-2 hover:border-muted"
      }`}
    >
      {children}
    </Link>
  );
}

export default async function ToValidatePage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const { supabase, user } = await requireUser();
  // « Mes brouillons » : ceux attribués à l'utilisateur, et les relances de ces brouillons.
  const mine = mes === "1";
  const withMail = await companiesWithMail();
  const pendingQuery = supabase
    .from("offer_drafts")
    .select(
      "id, kind, status, recipient_email, content, updated_at, project_id, company_id, assigned_to, projects(title, description, commune, canton, offer_deadline, inquiry_end), companies(name)",
    )
    .in("status", ["brouillon", "pret"]);
  const sentQuery = supabase
    .from("offer_drafts")
    .select("id, kind, recipient_email, sent_at, project_id, company_id, projects(title, description), companies(name)")
    .eq("status", "envoye");
  const followUpsQuery = supabase
    .from("follow_ups")
    .select(
      "id, reason, subject, body, recipient_email, send_error, offer_drafts!inner(project_id, company_id, sent_at, assigned_to, profiles(full_name), projects(title, description, commune, decision_on), companies(name))",
    )
    .eq("status", "a_valider");
  const [{ data: pending }, { data: sent }, { data: followUps }, { count: mineCount }, members] = await Promise.all([
    (mine ? pendingQuery.eq("assigned_to", user.id) : pendingQuery).order("updated_at", { ascending: false }).limit(100),
    (mine ? sentQuery.eq("assigned_to", user.id) : sentQuery).order("sent_at", { ascending: false, nullsFirst: false }).limit(20),
    (mine ? followUpsQuery.eq("offer_drafts.assigned_to", user.id) : followUpsQuery).order("created_at", { ascending: false }).limit(100),
    supabase
      .from("offer_drafts")
      .select("id", { count: "exact", head: true })
      .in("status", ["brouillon", "pret"])
      .eq("assigned_to", user.id),
    memberOptions(supabase),
  ]);
  // Signature de chaque entreprise concernée, montrée à la relecture d'une relance.
  const followUpCompanyIds = [...new Set((followUps ?? []).map((f) => f.offer_drafts.company_id))];
  const { data: followUpCompanies } = followUpCompanyIds.length
    ? await supabase.from("companies").select("*").in("id", followUpCompanyIds)
    : { data: [] };
  const signatures = new Map((followUpCompanies ?? []).map((c) => [c.id, signatureBlock(c)]));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Brouillons"
        title="À valider"
        description="Relisez chaque brouillon, complétez le destinataire puis « Valider et envoyer ». Rien ne part sans votre clic."
      >
        <div className="flex flex-wrap items-center gap-3">
          <FollowUpsButton />
          <PrepareButton />
        </div>
      </PageHeader>
      <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
        Chaque matin, un brouillon est préparé automatiquement pour chaque opportunité vaudoise pertinente, ainsi que les relances
        des envois restés sans réponse et des permis délivrés. « Valider et envoyer » apparaît dès que le destinataire est connu et
        que la boîte e-mail de l&apos;entreprise est configurée.
      </p>

      <div className="flex flex-wrap gap-2">
        <FilterChip href="/a-valider" active={!mine}>
          Tous
        </FilterChip>
        <FilterChip href="/a-valider?mes=1" active={mine}>
          Mes brouillons{mineCount ? ` (${mineCount})` : ""}
        </FilterChip>
      </div>

      {pending && pending.length > 0 ? (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {pending.map((d) => {
            const content = d.content as unknown as OfferContent;
            const missing = content.missing_info?.length ?? 0;
            const title = d.projects?.title ?? d.projects?.description ?? "Projet";
            return (
              <li key={d.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/projets/${d.project_id}/offre/${d.company_id}`} className="line-clamp-2 font-medium hover:text-accent hover:underline">
                    {title}
                  </Link>
                  <p className="text-sm text-muted">
                    {[d.companies?.name, d.kind === "offre" ? "Offre" : "Prise de contact", d.projects?.commune, d.projects?.canton]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p className="text-sm">
                    {d.recipient_email ? (
                      <span className="text-fg-2">À : {d.recipient_email}</span>
                    ) : (
                      <span className="text-warning">Destinataire à compléter</span>
                    )}
                    {missing > 0 && <span className="ml-3 text-warning">{missing} information{missing > 1 ? "s" : ""} à compléter</span>}
                  </p>
                  <div className="mt-1">
                    <AssignSelect draftId={d.id} assignedTo={d.assigned_to} members={members} />
                  </div>
                </div>
                <DraftActions
                  draftId={d.id}
                  href={`/projets/${d.project_id}/offre/${d.company_id}`}
                  recipient={d.recipient_email}
                  canSend={withMail.has(d.company_id)}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center text-muted">
          {mine
            ? "Aucun brouillon à valider ne vous est attribué."
            : "Rien à valider pour l'instant. Cliquez sur « Préparer les brouillons de la semaine »."}
        </p>
      )}

      <section id="relances" className="scroll-mt-24 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Relances</h2>
          {followUps && followUps.length > 0 && <span className="text-sm text-muted">{followUps.length} à valider</span>}
        </div>
        {followUps && followUps.length > 0 ? (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {followUps.map((f) => {
              const draft = f.offer_drafts;
              const badge = reasonBadge(f.reason, draft?.sent_at, draft?.projects?.decision_on);
              const title = draft?.projects?.title ?? draft?.projects?.description ?? "Projet";
              return (
                <FollowUpItem
                  key={f.id}
                  followUpId={f.id}
                  recipient={f.recipient_email}
                  subject={f.subject}
                  body={f.body}
                  signature={(draft && signatures.get(draft.company_id)) ?? ""}
                  canSend={!!draft && withMail.has(draft.company_id)}
                >
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>{badge.label}</span>
                  <Link
                    href={draft ? `/projets/${draft.project_id}/offre/${draft.company_id}` : "/a-valider"}
                    className="mt-1 line-clamp-2 font-medium hover:text-accent hover:underline"
                  >
                    {title}
                  </Link>
                  <p className="text-sm text-muted">
                    {[
                      draft?.companies?.name,
                      draft?.projects?.commune,
                      draft?.sent_at && `premier e-mail le ${formatDate(draft.sent_at)}`,
                      draft?.assigned_to && `attribué à ${displayName(draft.profiles?.full_name)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p className="truncate text-sm text-fg-2">Objet : {f.subject}</p>
                  <p className="text-sm break-words">
                    {f.recipient_email ? (
                      <span className="text-fg-2">À : {f.recipient_email}</span>
                    ) : (
                      <span className="text-warning">Destinataire à compléter</span>
                    )}
                  </p>
                  {f.send_error && <p className="text-xs text-danger">Dernier envoi échoué : {f.send_error}</p>}
                </FollowUpItem>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-2xl border border-dashed border-line-strong bg-surface p-5 text-center text-sm text-muted">
            {mine ? "Aucune relance sur vos brouillons. " : "Aucune relance à valider. "}Elles sont préparées chaque matin : envoi sans
            réponse depuis {FOLLOWUP_DAYS} jours, ou permis délivré pour un projet vaudois.
          </p>
        )}
      </section>

      {sent && sent.length > 0 && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Envoyés récemment</h2>
            <Link href="/suivi" className="text-sm font-medium text-accent hover:underline">
              Suivre les réponses →
            </Link>
          </div>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface text-sm">
            {sent.map((d) => (
              <li key={d.id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
                <Link href={`/projets/${d.project_id}/offre/${d.company_id}`} className="hover:underline">
                  {d.projects?.title ?? d.projects?.description} — {d.companies?.name}
                </Link>
                <span className="text-muted">
                  {d.recipient_email} · {formatDateTime(d.sent_at)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
