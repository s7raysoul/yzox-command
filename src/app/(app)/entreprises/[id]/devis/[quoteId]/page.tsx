import { ChevronDown, CircleAlert, Hourglass, TriangleAlert } from "lucide-react";
import { notFound } from "next/navigation";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth";
import { shortDate } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { QUOTE_STALE_MS } from "@/quotes/limits";
import type { QuotePosition } from "@/quotes/positions";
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
      .select("id, company_id, title, client_name, client_address, description, files, status, error, positions, remarks, version, created_at")
      .eq("id", quoteId)
      .maybeSingle(),
    supabase.from("companies").select("id, name").eq("id", id).maybeSingle(),
  ]);
  // Le devis doit appartenir à l'entreprise de l'adresse.
  if (!quote || !company || quote.company_id !== company.id) notFound();

  const stale = quote.status === "processing" && isStale(quote.created_at);
  const failed = quote.status === "error" || stale;
  const files = (Array.isArray(quote.files) ? quote.files : []) as unknown as PlanReport[];
  // Seul ce que l'éditeur affiche part au navigateur.
  const positions: EditorPosition[] = ((Array.isArray(quote.positions) ? quote.positions : []) as unknown as QuotePosition[]).map((p) => ({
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
            positions={positions}
          />
        </>
      )}

      <Panel
        title="Supprimer le devis"
        description="Le devis et ses postes sont effacés. Une confirmation vous est demandée."
        action={<DeleteQuoteButton quoteId={quote.id} title={quote.title} />}
        className="pb-5"
      />
    </div>
  );
}
