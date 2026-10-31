import { ChevronDown, CircleAlert, Hourglass, MailCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth";
import { formatDate, shortDate } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { mailSettingsSummary } from "@/mail/send";
import { quoteEmail } from "@/quotes/email";
import { QUOTE_STALE_MS } from "@/quotes/limits";
import { quoteTotals, type QuotePosition } from "@/quotes/positions";
import { PageHeader } from "../../../../page-header";
import { AutoRefresh } from "./auto-refresh";
import { DeleteQuoteButton } from "./delete-quote-button";
import { QuoteEditor, type EditorPosition } from "./quote-editor";

type PlanReport = { name: string; size?: number; note?: string };

/** Lecture « en cours » depuis trop longtemps : la tâche de fond a été interrompue. */
function isStale(createdAt: string) {
  return Date.now() - Date.parse(createdAt) > QUOTE_STALE_MS;
}

/** Message d'erreur repris au milieu d'une phrase : sans point final, minuscule initiale (sauf sigle). */
function clause(text: string) {
  const trimmed = text.trim().replace(/[.\s]+$/, "");
  return /^\p{Lu}\p{Ll}/u.test(trimmed) ? trimmed.charAt(0).toLowerCase() + trimmed.slice(1) : trimmed;
}

export default async function QuotePage({ params }: { params: Promise<{ id: string; quoteId: string }> }) {
  const { id, quoteId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(quoteId)) notFound();
  const { supabase } = await requireUser();

  const [{ data: quote }, { data: company }] = await Promise.all([
    supabase
      .from("quotes")
      .select(
        "id, company_id, title, client_name, client_address, client_email, description, files, status, error, positions, remarks, version, created_at, sent_at, sent_version, sent_to, sent_subject, sent_message_id, send_error",
      )
      .eq("id", quoteId)
      .maybeSingle(),
    supabase
      .from("companies")
      .select("id, name, legal_name, signature, signatory_name, signatory_role, phone, website")
      .eq("id", id)
      .maybeSingle(),
  ]);
  // Le devis doit appartenir à l'entreprise de l'adresse.
  if (!quote || !company || quote.company_id !== company.id) notFound();
  // Lu seulement après le contrôle d'accès ci-dessus (clé de service) : adresse d'envoi, sans le mot de passe.
  const mail = quote.status === "done" ? await mailSettingsSummary(company.id) : null;

  const stale = quote.status === "processing" && isStale(quote.created_at);
  const failed = quote.status === "error" || stale;
  const files = (Array.isArray(quote.files) ? quote.files : []) as unknown as PlanReport[];
  // Seul ce que l'éditeur affiche part au navigateur.
  const stored = (Array.isArray(quote.positions) ? quote.positions : []) as unknown as QuotePosition[];
  const positions: EditorPosition[] = stored.map((p) => ({
    cfc: p.cfc,
    designation: p.designation,
    quantity: p.quantity,
    unit: p.unit,
    item_label: p.item_label,
    unit_price: p.unit_price,
    confidence: p.confidence,
    source: p.source,
    note: p.note,
  }));
  const proposed = quoteEmail(quote, company, quoteTotals(stored));
  // Marqué comme envoyé à la main (entreprise sans réglages d'envoi) : ni objet ni e-mail enregistrés.
  const markedOnly = quote.sent_subject === null && quote.sent_message_id === null;

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={{ href: `/entreprises/${company.id}/devis`, label: "Devis sur plans" }}
        title={quote.title}
        description={
          <Meta>
            <MetaItem kind="person">{quote.client_name}</MetaItem>
            <MetaItem kind="date">Créé le {shortDate(quote.created_at)}</MetaItem>
          </Meta>
        }
      />

      {quote.status === "processing" && !stale && (
        <>
          <Notice icon={<Hourglass aria-hidden />}>
            Lecture des plans par l&apos;IA en cours. Comptez quelques minutes : vous pouvez quitter cette page, le devis s&apos;affichera ici dès
            qu&apos;il sera prêt.
          </Notice>
          <AutoRefresh />
        </>
      )}

      {failed && (
        <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
          La lecture des plans a échoué : {stale ? "délai dépassé" : clause(quote.error ?? "erreur inconnue")}.{" "}
          {stale
            ? "Les plans seront effacés automatiquement ; supprimez ce devis pour les effacer tout de suite."
            : "Les plans n'ont pas été conservés."}{" "}
          Créez un nouveau devis en les déposant à nouveau.
        </Notice>
      )}

      {quote.status === "done" && (
        <>
          {(quote.sent_at || quote.send_error) && (
            <div className="space-y-3">
              {quote.send_error && (
                <Notice tone="danger" icon={<CircleAlert aria-hidden />}>
                  Le dernier envoi a échoué : {clause(quote.send_error)}.
                </Notice>
              )}
              {quote.sent_at && (
                <Notice icon={<MailCheck aria-hidden />}>
                  {markedOnly || !quote.sent_to ? (
                    <>Marqué comme envoyé le {formatDate(quote.sent_at)}.</>
                  ) : (
                    <>
                      Envoyé le {formatDate(quote.sent_at)} à <span className="break-all">{quote.sent_to}</span>.
                    </>
                  )}{" "}
                  {quote.sent_version !== null && quote.version > quote.sent_version && (
                    <>Modifié depuis l&apos;envoi : renvoyez-le si le client doit avoir la dernière version. </>
                  )}
                  <Link href="/suivi" className="font-medium text-accent hover:underline">
                    Voir le suivi
                  </Link>
                </Notice>
              )}
            </div>
          )}

          <div className="space-y-3">
            <Notice tone="warning" icon={<TriangleAlert aria-hidden />}>
              Quantités lues sur les plans par l&apos;IA : vérifiez-les avant d&apos;envoyer le devis.
            </Notice>
            <details className="group rounded-row border border-line bg-surface">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-row px-4 py-2 font-medium text-fg hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                Hypothèses de l&apos;IA
                <ChevronDown className="shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
              </summary>
              <div className="space-y-4 border-t border-line px-4 py-4 text-small">
                {quote.remarks && (
                  <section>
                    <p className="font-medium text-fg">Hypothèses et points à vérifier</p>
                    <p className="mt-1 whitespace-pre-line text-fg-2">{quote.remarks}</p>
                  </section>
                )}
                <section>
                  <p className="font-medium text-fg">Travaux décrits</p>
                  <p className="mt-1 whitespace-pre-line text-fg-2">{quote.description}</p>
                </section>
                <section>
                  <p className="font-medium text-fg">Plans lus</p>
                  {files.length > 0 ? (
                    <ul className="mt-1 space-y-1 text-fg-2">
                      {files.map((f, i) => (
                        <li key={i} className="break-words">
                          {f.name}
                          {f.note && <span className="text-muted"> ({clause(f.note)})</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-muted">Aucun nom de plan conservé.</p>
                  )}
                </section>
              </div>
            </details>
          </div>

          <QuoteEditor
            quoteId={quote.id}
            version={quote.version}
            title={quote.title}
            clientName={quote.client_name}
            clientAddress={quote.client_address}
            clientEmail={quote.client_email}
            positions={positions}
            send={{
              companyId: company.id,
              from: mail?.smtp_user ?? null,
              subject: proposed.subject,
              body: proposed.body,
              sent: quote.sent_at !== null,
              sentVersion: quote.sent_version,
              emailed: quote.sent_message_id !== null,
              lastTo: quote.sent_to,
            }}
          />
        </>
      )}

      <Panel
        title="Supprimer le devis"
        description="Le devis et ses postes sont effacés. Une confirmation vous est demandée."
        action={<DeleteQuoteButton quoteId={quote.id} title={quote.title} sent={quote.sent_at !== null} />}
        className="pb-5"
      />
    </div>
  );
}
