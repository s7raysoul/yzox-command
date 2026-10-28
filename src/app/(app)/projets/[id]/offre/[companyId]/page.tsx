import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { mailSettingsSummary } from "@/mail/send";
import { bidderInfo } from "@/offers/bidder";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { outgoingEmail } from "@/offers/emails";
import { generateDraft, saveDraft } from "../actions";
import { GenerateButton } from "../generate-button";
import { DraftEditor } from "./draft-editor";

const CHECKLIST_STATUS = {
  dans_le_profil: { label: "Dans la fiche", className: "bg-emerald-50 text-emerald-800" },
  a_preparer: { label: "À préparer", className: "bg-amber-50 text-amber-800" },
  a_verifier: { label: "À vérifier", className: "bg-slate-100 text-slate-600" },
} as const;

function mailto(to: string | null, subject: string, body: string) {
  return `mailto:${to ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export default async function OfferPage({ params }: { params: Promise<{ id: string; companyId: string }> }) {
  const { id, companyId } = await params;
  const { supabase } = await requireUser();

  const [{ data: project }, { data: company }, { data: draft }] = await Promise.all([
    supabase.from("projects").select("*").eq("id", id).maybeSingle(),
    supabase.from("companies").select("*").eq("id", companyId).maybeSingle(),
    supabase.from("offer_drafts").select("*").eq("project_id", id).eq("company_id", companyId).maybeSingle(),
  ]);
  if (!project || !company) notFound();

  const kind: OfferKind = project.kind === "appel_offres" ? "offre" : "prise_de_contact";
  const title = project.title ?? project.description ?? "Projet";
  const generate = generateDraft.bind(null, project.id, company.id);
  const content = draft ? (draft.content as unknown as OfferContent) : null;
  const info = bidderInfo(company);
  const mailSettings = await mailSettingsSummary(company.id);
  const email = content ? outgoingEmail(kind, content, project, company) : null;
  const recipient = draft?.recipient_email ?? (kind === "offre" ? project.contact_email : null);

  return (
    <div className="space-y-6">
      <Link href={`/projets/${project.id}`} className="text-sm font-medium text-amber-700 hover:underline">
        ← Retour au projet
      </Link>
      <header className="space-y-1">
        <p className="text-sm text-slate-500">
          {kind === "offre" ? "Offre" : "Prise de contact"} · {company.name}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {project.offer_deadline && (
          <p className="text-sm font-medium">Offres jusqu&apos;au {formatDateTime(project.offer_deadline)}</p>
        )}
      </header>

      {!draft || !content ? (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-600">
            L&apos;IA prépare {kind === "offre" ? "la lettre d'accompagnement, l'organisation du chantier, la présentation des références, la liste des pièces et les questions à poser" : "l'e-mail et le courrier à l'architecte ou au maître d'ouvrage"} à partir du projet et de la fiche de {company.name}.
          </p>
          <GenerateButton action={generate} label="Préparer avec l'IA" />
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
            {draft.sent_at && (
              <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                Envoyé le {formatDateTime(draft.sent_at)} à {draft.recipient_email}.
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

          <aside className="space-y-4">
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="font-semibold">Exporter</h2>
              <a
                href={`/api/offres/${draft.id}/docx`}
                className="block rounded-lg bg-amber-600 px-4 py-2 text-center text-sm font-medium text-white hover:bg-amber-700"
              >
                Télécharger en Word
              </a>
              {email && (
                <a
                  href={mailto(recipient, email.subject, email.text)}
                  className="block rounded-lg border border-slate-300 px-4 py-2 text-center text-sm font-medium hover:bg-slate-50"
                >
                  {kind === "offre" ? "Questions dans ma messagerie" : "Ouvrir l'e-mail dans ma messagerie"}
                </a>
              )}
              <p className="text-xs text-slate-500">
                Enregistrez vos modifications avant d&apos;exporter. Rien ne part sans votre clic sur « Valider et envoyer ».
              </p>
            </div>

            {content.missing_info.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
                <h2 className="mb-2 font-semibold text-amber-900">À compléter</h2>
                <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900">
                  {content.missing_info.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
                <Link href={`/entreprises/${company.id}`} className="mt-2 inline-block text-sm font-medium text-amber-800 underline">
                  Compléter la fiche de {company.name}
                </Link>
              </div>
            )}

            {content.internal_notes.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h2 className="mb-2 font-semibold">À vérifier avant l&apos;envoi</h2>
                <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {content.internal_notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}

            {content.documents_checklist.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h2 className="mb-2 font-semibold">Pièces à joindre</h2>
                <ul className="space-y-2 text-sm">
                  {content.documents_checklist.map((d, i) => (
                    <li key={i}>
                      <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${CHECKLIST_STATUS[d.status].className}`}>
                        {CHECKLIST_STATUS[d.status].label}
                      </span>
                      {d.item}
                      {d.note && <span className="block text-xs text-slate-500">{d.note}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {kind === "offre" && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h2 className="mb-2 font-semibold">Renseignements du soumissionnaire</h2>
                <dl className="space-y-1 text-sm">
                  {info.map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3">
                      <dt className="text-slate-500">{label}</dt>
                      <dd className={value ? "text-right text-slate-800" : "text-right text-amber-700"}>{value ?? "à compléter"}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">
              <p className="mb-2 text-slate-500">Brouillon rédigé le {formatDateTime(draft.created_at)}.</p>
              <GenerateButton
                action={generate}
                label="Régénérer avec l'IA"
                confirmMessage="Remplacer le brouillon actuel (et vos modifications) par une nouvelle version ?"
              />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
