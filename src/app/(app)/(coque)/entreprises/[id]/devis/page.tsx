import { FileText, Library } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { shortCompanyName } from "@/app/(app)/tri/labels";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Montant } from "@/components/ui/montant";
import { Panel, listClass, rowClass } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { shortDate } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { displayPositions, quoteAmounts } from "@/quotes/amounts";
import { quoteCompanies } from "@/quotes/companies";
import { nomDuClient } from "@/quotes/ecriture";
import { QUOTE_STALE_MS } from "@/quotes/limits";
import { quoteTotals } from "@/quotes/positions";
import { PageHeader } from "../../../page-header";
import { QuoteForm } from "./quote-form";
import { lienDuDevis } from "@/quotes/lien-du-devis";

const MAX_LISTED = 100;

/** Lecture « en cours » depuis trop longtemps : la tâche de fond a été interrompue. */
function isStale(createdAt: string) {
  return Date.now() - Date.parse(createdAt) > QUOTE_STALE_MS;
}

// Une seule lecture de l'entreprise par requête, pour le titre de l'onglet et pour la page.
const loadCompany = cache(async (id: string) => {
  if (!UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  const { data } = await supabase.from("companies").select("id, name").eq("id", id).maybeSingle();
  return data;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const company = await loadCompany((await params).id);
  return { title: company ? `Devis de ${shortCompanyName(company.name)}` : "Page introuvable" };
}

export default async function QuotesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();

  const [company, { count: priceCount }, { data: quotes, count: quoteCount }, choices] = await Promise.all([
    loadCompany(id),
    supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", id),
    // Les postes donnent le total (même règle d'arrondi que la page du devis et le PDF) et les prix manquants ; un devis
    // accepté garde ses montants acceptés.
    supabase
      .from("quotes")
      .select(
        "id, number, title, client_name, status, positions, total, version, created_at, updated_at, sent_at, accepted_at, accepted_version, accepted_net, accepted_gross, outcome_amount, discount_kind, discount_value, cash_discount_percent, cash_discount_days",
        { count: "exact" },
      )
      .eq("company_id", id)
      .order("created_at", { ascending: false })
      .limit(MAX_LISTED),
    // Les autres entreprises de l'équipe : le même devis peut être préparé pour plusieurs à la fois.
    quoteCompanies(supabase),
  ]);
  if (!company) notFound();

  const rows = (quotes ?? []).map((q) => {
    const done = q.status === "done";
    const failed = q.status === "error" || (q.status === "processing" && isStale(q.updated_at));
    return {
      ...q,
      failed,
      processing: q.status === "processing" && !failed,
      total: done ? quoteAmounts(q).net : null,
      missing: done ? quoteTotals(displayPositions(q)).missing : 0,
    };
  });

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={{ href: `/entreprises/${company.id}`, label: company.name }}
        title="Devis sur plans"
        description="Déposez les plans d'un chantier et décrivez les travaux : l'IA mesure les quantités sur les plans et reprend vos prix unitaires."
      />

      <Panel title="Nouveau devis">
        {priceCount ? (
          <QuoteForm companies={choices} companyId={company.id} />
        ) : (
          <div className="flex flex-col gap-3 rounded-row bg-surface-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2.5 text-fg-2">
              <Library className="mt-0.5 shrink-0 text-muted" aria-hidden />
              <span>Bibliothèque de prix vide pour {company.name} : l&apos;IA n&apos;aurait aucun prix à reprendre.</span>
            </p>
            <Link
              href={`/entreprises/${company.id}/prix`}
              className="inline-flex h-10 shrink-0 items-center text-small font-medium text-accent hover:underline pointer-fine:lg:h-8"
            >
              Ajouter les prix de l&apos;entreprise
            </Link>
          </div>
        )}
      </Panel>

      <Panel title="Devis" flush>
        {rows.length === 0 ? (
          <EmptyState icon={<FileText aria-hidden />} title="Aucun devis pour l'instant" className="border-t border-line">
            {priceCount
              ? "Déposez les plans d'un chantier ci-dessus pour obtenir un premier devis."
              : "Ajoutez d'abord les prix de l'entreprise : vous pourrez ensuite déposer des plans."}
          </EmptyState>
        ) : (
          <ul className={cn(listClass, "border-t border-line")}>
            {rows.map((q) => (
              <li key={q.id}>
                <Link href={lienDuDevis(q.id)} className={rowClass}>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                      <p className="line-clamp-2 min-w-0 font-medium text-fg">{q.title}</p>
                      {q.processing && <Badge dot>Lecture en cours</Badge>}
                      {q.accepted_at ? <Badge tone="success">Accepté</Badge> : q.sent_at && <Badge tone="success">Envoyé</Badge>}
                      {q.failed && <Badge tone="danger">Échec</Badge>}
                      {q.missing > 0 && (
                        <Badge tone="warning">
                          {q.missing} prix manquant{q.missing > 1 ? "s" : ""}
                        </Badge>
                      )}
                    </div>
                    <Meta className="mt-1">
                      <MetaItem kind="reference">N° {q.number}</MetaItem>
                      <MetaItem kind="person">{nomDuClient(q.client_name) || null}</MetaItem>
                      <MetaItem kind="date">Créé le {shortDate(q.created_at)}</MetaItem>
                    </Meta>
                  </div>
                  {q.total !== null && <Montant value={q.total} tax="HT" className="shrink-0 text-right text-fg" />}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {quoteCount != null && quoteCount > rows.length && (
          <p className="border-t border-line px-5 pt-3 pb-1 text-small text-muted lg:px-6">
            Les {rows.length} devis les plus récents sur {formatCount(quoteCount)}.
          </p>
        )}
      </Panel>
    </div>
  );
}
