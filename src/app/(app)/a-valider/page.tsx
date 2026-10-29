import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { companiesWithMail } from "@/mail/send";
import type { OfferContent } from "@/offers/draft";
import { PageHeader } from "../page-header";
import { DraftActions } from "./draft-actions";
import { PrepareButton } from "./prepare-button";


export default async function ToValidatePage() {
  const { supabase } = await requireUser();
  const withMail = await companiesWithMail();
  const [{ data: pending }, { data: sent }] = await Promise.all([
    supabase
      .from("offer_drafts")
      .select("id, kind, status, recipient_email, content, updated_at, project_id, company_id, projects(title, description, commune, canton, offer_deadline, inquiry_end), companies(name)")
      .in("status", ["brouillon", "pret"])
      .order("updated_at", { ascending: false })
      .limit(100),
    supabase
      .from("offer_drafts")
      .select("id, kind, recipient_email, sent_at, project_id, company_id, projects(title, description), companies(name)")
      .eq("status", "envoye")
      .order("sent_at", { ascending: false, nullsFirst: false })
      .limit(20),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Brouillons"
        title="À valider"
        description="Relisez chaque brouillon, complétez le destinataire puis « Valider et envoyer ». Rien ne part sans votre clic."
      >
        <PrepareButton />
      </PageHeader>
      <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
        Chaque matin, un brouillon est préparé automatiquement pour chaque opportunité vaudoise pertinente. « Valider et envoyer »
        apparaît dès que le destinataire est connu et que la boîte e-mail de l&apos;entreprise est configurée.
      </p>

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
          Rien à valider pour l&apos;instant. Cliquez sur « Préparer les brouillons de la semaine ».
        </p>
      )}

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
