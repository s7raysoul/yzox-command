import { Library } from "lucide-react";
import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth";
import { quoteCompanies } from "@/quotes/companies";
import { QuoteForm } from "../../entreprises/[id]/devis/quote-form";
import { PageHeader } from "../../page-header";

/** Devis sur plans pour plusieurs entreprises à la fois, ouvert depuis l'accueil : aucune entreprise cochée au départ. */
export default async function NewQuotePage() {
  const { supabase } = await requireUser();
  const companies = await quoteCompanies(supabase);

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={{ href: "/", label: "Accueil" }}
        title="Nouveau devis"
        description="Déposez les plans d'un chantier une seule fois et cochez les entreprises concernées : chacune reçoit son devis, chiffré avec ses propres prix."
      />

      <Panel>
        {companies.some((c) => c.priced) ? (
          <QuoteForm companies={companies} />
        ) : (
          <div className="flex flex-col gap-3 rounded-row bg-surface-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2.5 text-fg-2">
              <Library className="mt-0.5 shrink-0 text-muted" aria-hidden />
              <span>Aucune entreprise n&apos;a de prix dans sa bibliothèque : l&apos;IA n&apos;aurait aucun prix à reprendre.</span>
            </p>
            <Link
              href="/entreprises"
              className="inline-flex h-10 shrink-0 items-center text-small font-medium text-accent hover:underline pointer-fine:lg:h-8"
            >
              Voir les entreprises
            </Link>
          </div>
        )}
      </Panel>
    </div>
  );
}
