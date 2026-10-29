import Link from "next/link";
import { notFound } from "next/navigation";
import { latestDocumentsByType, type LatestDocument } from "@/documents/expiring";
import { isUsable } from "@/documents/status";
import { docTypeShort, matchDocTypes } from "@/documents/types";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import { mailSettingsSummary } from "@/mail/send";
import { bidderInfo } from "@/offers/bidder";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { outgoingEmail } from "@/offers/emails";
import { memberOptions } from "@/team/members";
import { AssignSelect } from "../../../../assign-select";
import { saveDraft } from "../actions";
import { GenerateButton } from "../generate-button";
import { DraftEditor } from "./draft-editor";

const CHECKLIST_STATUS = {
  dans_le_profil: { label: "Dans la fiche", className: "bg-success-soft text-success" },
  a_preparer: { label: "À préparer", className: "bg-accent-soft text-accent" },
  a_verifier: { label: "À vérifier", className: "bg-surface-2 text-muted" },
} as const;

/** Pièces demandées couvertes par le dossier administratif de l'entreprise (correspondance par mots-clés : indication). */
function documentCoverage(item: string, documents: Map<string, LatestDocument>) {
  const types = matchDocTypes(item);
  const valid = types.flatMap((t) => {
    const doc = documents.get(t);
    return doc && isUsable(doc.status) ? [doc] : [];
  });
  const expired = types.flatMap((t) => {
    const doc = documents.get(t);
    return doc && !isUsable(doc.status) ? [doc] : [];
  });
  return { valid, expired, covered: types.length > 0 && valid.length === types.length };
}

function documentName(d: LatestDocument) {
  const name = docTypeShort(d.doc_type);
  return d.expires_on ? `${name} (jusqu'au ${formatDate(d.expires_on)})` : name;
}

function mailto(to: string | null, subject: string, body: string) {
  return `mailto:${to ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export default async function OfferPage({ params }: { params: Promise<{ id: string; companyId: string }> }) {
  const { id, companyId } = await params;
  const { supabase } = await requireUser();

  const [{ data: project }, { data: company }, { data: draft }, members] = await Promise.all([
    supabase.from("projects").select("*").eq("id", id).maybeSingle(),
    supabase.from("companies").select("*").eq("id", companyId).maybeSingle(),
    supabase.from("offer_drafts").select("*").eq("project_id", id).eq("company_id", companyId).maybeSingle(),
    memberOptions(supabase),
  ]);
  if (!project || !company) notFound();

  const kind: OfferKind = project.kind === "appel_offres" ? "offre" : "prise_de_contact";
  const title = project.title ?? project.description ?? "Projet";
  const content = draft ? (draft.content as unknown as OfferContent) : null;
  const info = bidderInfo(company);
  const mailSettings = await mailSettingsSummary(company.id);
  const email = content ? outgoingEmail(kind, content, project, company) : null;
  const recipient = draft?.recipient_email ?? (kind === "offre" ? project.contact_email : null);
  const checklist = content?.documents_checklist ?? [];
  const companyDocuments = checklist.length > 0 ? await latestDocumentsByType(supabase, company.id) : new Map<string, LatestDocument>();
  const coverage = checklist.map((d) => documentCoverage(d.item, companyDocuments));
  const coveredCount = coverage.filter((c) => c.covered).length;

  return (
    <div className="space-y-6">
      <Link href={`/projets/${project.id}`} className="text-sm font-medium text-accent hover:underline">
        ← Retour au projet
      </Link>
      <header className="space-y-1">
        <p className="text-sm text-muted">
          {kind === "offre" ? "Offre" : "Prise de contact"} · {company.name}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {project.offer_deadline && (
          <p className="text-sm font-medium">Offres jusqu&apos;au {formatDateTime(project.offer_deadline)}</p>
        )}
      </header>

      {!draft || !content ? (
        <section className="space-y-3 rounded-2xl border border-line bg-surface p-5">
          <p className="text-sm text-muted">
            L&apos;IA prépare {kind === "offre" ? "la lettre d'accompagnement, l'organisation du chantier, la présentation des références, la liste des pièces et les questions à poser" : "l'e-mail et le courrier à l'architecte ou au maître d'ouvrage"} à partir du projet et de la fiche de {company.name}.
          </p>
          <GenerateButton projectId={project.id} companyId={company.id} label="Préparer avec l'IA" />
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <section className="rounded-2xl border border-line bg-surface p-5 lg:col-span-2">
            {draft.sent_at && (
              <p className="mb-4 rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
                Envoyé le {formatDateTime(draft.sent_at)}
                {draft.recipient_email && ` à ${draft.recipient_email}`}.{" "}
                <Link href="/suivi" className="font-medium underline">
                  Suivre la réponse
                </Link>
              </p>
            )}
            <DraftEditor
              kind={kind}
              content={content}
              status={draft.status}
              recipient={recipient}
              sendFrom={mailSettings?.smtp_user ?? null}
              sentAt={draft.sent_at}
              action={saveDraft.bind(null, draft.id)}
            />
          </section>

          <aside className="min-w-0 space-y-4">
            <div className="space-y-2 rounded-2xl border border-line bg-surface p-5">
              <h2 className="font-semibold">Responsable</h2>
              <AssignSelect draftId={draft.id} assignedTo={draft.assigned_to} members={members} />
              <p className="text-xs text-muted">
                Le brouillon apparaît dans «&nbsp;Mes brouillons&nbsp;» de la personne choisie (page À valider).
              </p>
            </div>

            <div className="space-y-2 rounded-2xl border border-line bg-surface p-5">
              <h2 className="font-semibold">Exporter</h2>
              <a
                href={`/api/offres/${draft.id}/docx`}
                className="block rounded-lg bg-accent px-4 py-2 text-center text-sm font-medium text-white hover:bg-accent-hover"
              >
                Télécharger en Word
              </a>
              {email && (
                <a
                  href={mailto(recipient, email.subject, email.text)}
                  className="block rounded-lg border border-line-strong px-4 py-2 text-center text-sm font-medium hover:bg-surface-2"
                >
                  {kind === "offre" ? "Questions dans ma messagerie" : "Ouvrir l'e-mail dans ma messagerie"}
                </a>
              )}
              <p className="text-xs text-muted">
                Enregistrez vos modifications avant d&apos;exporter. Rien ne part sans votre clic sur « Valider et envoyer ».
              </p>
            </div>

            {content.missing_info.length > 0 && (
              <div className="rounded-2xl border border-warning/30 bg-warning-soft p-5">
                <h2 className="mb-2 font-semibold text-warning">À compléter</h2>
                <ul className="list-disc space-y-1 pl-5 text-sm text-warning">
                  {content.missing_info.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
                <Link href={`/entreprises/${company.id}`} className="mt-2 inline-block text-sm font-medium text-accent underline">
                  Compléter la fiche de {company.name}
                </Link>
              </div>
            )}

            {content.internal_notes.length > 0 && (
              <div className="rounded-2xl border border-line bg-surface p-5">
                <h2 className="mb-2 font-semibold">À vérifier avant l&apos;envoi</h2>
                <ul className="list-disc space-y-1 pl-5 text-sm text-fg-2">
                  {content.internal_notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}

            {checklist.length > 0 && (
              <div className="rounded-2xl border border-line bg-surface p-5">
                <h2 className="mb-2 font-semibold">Pièces à joindre</h2>
                <ul className="space-y-2 text-sm">
                  {checklist.map((d, i) => (
                    <li key={i} className="break-words">
                      <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${CHECKLIST_STATUS[d.status].className}`}>
                        {CHECKLIST_STATUS[d.status].label}
                      </span>
                      {d.item}
                      {d.note && <span className="block text-xs text-muted">{d.note}</span>}
                      {coverage[i].valid.length > 0 && (
                        <span className="mt-1 block">
                          <span className="inline-block max-w-full rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
                            {coverage[i].valid.length > 1 ? "Documents valides" : "Document valide"} :{" "}
                            {coverage[i].valid.map(documentName).join(", ")}
                          </span>
                        </span>
                      )}
                      {coverage[i].expired.length > 0 && (
                        <span className="mt-1 block">
                          <span className="inline-block max-w-full rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">
                            {coverage[i].expired.length > 1 ? "Documents expirés" : "Document expiré"} :{" "}
                            {coverage[i].expired.map((e) => docTypeShort(e.doc_type)).join(", ")}
                          </span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
                  {coveredCount} pièce{coveredCount > 1 ? "s" : ""} sur {checklist.length} couverte{coveredCount > 1 ? "s" : ""} par le
                  dossier administratif (indication).{" "}
                  <Link href={`/entreprises/${company.id}#documents`} className="font-medium text-accent hover:underline">
                    Gérer les documents
                  </Link>
                </p>
              </div>
            )}

            {kind === "offre" && (
              <div className="rounded-2xl border border-line bg-surface p-5">
                <h2 className="mb-2 font-semibold">Renseignements du soumissionnaire</h2>
                <dl className="space-y-1 text-sm">
                  {info.map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3">
                      <dt className="text-muted">{label}</dt>
                      <dd className={value ? "text-right text-fg" : "text-right text-warning"}>{value ?? "à compléter"}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="rounded-2xl border border-line bg-surface p-5 text-sm">
              <p className="mb-2 text-muted">Brouillon rédigé le {formatDateTime(draft.created_at)}.</p>
              <GenerateButton
                projectId={project.id}
                companyId={company.id}
                label="Régénérer avec l'IA"
                confirmMessage={
                  draft.status === "envoye"
                    ? "Ce message a déjà été envoyé. Le remplacer par un nouveau brouillon efface aussi son suivi et ses relances. Continuer ?"
                    : "Remplacer le brouillon actuel (et vos modifications) par une nouvelle version ?"
                }
              />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
