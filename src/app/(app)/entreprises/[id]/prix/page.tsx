import { Receipt, Search, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { shortCompanyName } from "@/app/(app)/tri/labels";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { inputClass } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { PageHeader } from "../../../page-header";
import { addPriceItem } from "./actions";
import { ImportForm } from "./import-form";
import { IndexForm } from "./index-form";
import { AddPriceItemForm, PriceItemRow } from "./price-item-row";

const PAGE = 1000;
const MAX_ITEMS = 10_000;

/** L'entreprise, lue une fois pour le titre de l'onglet et la page (cache de React). */
const loadCompany = cache(async (id: string) => {
  if (!UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  const { data } = await supabase.from("companies").select("id, name").eq("id", id).maybeSingle();
  return data;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const company = await loadCompany((await params).id);
  return { title: company ? `Prix de ${shortCompanyName(company.name)}` : "Page introuvable" };
}

export default async function PriceLibraryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { id } = await params;
  const { q } = await searchParams;
  const search = (q ?? "").trim().slice(0, 100);
  const company = await loadCompany(id);
  if (!company) notFound();
  const { supabase } = await requireUser();

  // Toute la bibliothèque, par pages de 1000 lignes (limite du serveur).
  const items: { id: string; cfc: string | null; designation: string; unit: string | null; unit_price: number; notes: string | null }[] = [];
  let total: number | null = null;
  for (let from = 0; from < MAX_ITEMS; from += PAGE) {
    let query = supabase
      .from("price_items")
      .select("id, cfc, designation, unit, unit_price, notes", { count: from === 0 ? "exact" : undefined })
      .eq("company_id", company.id);
    if (search) {
      // Caractères qui ont un sens dans un filtre PostgREST retirés de la recherche.
      const term = search.replace(/[%_,()*"\\]/g, " ").trim();
      if (term) query = query.or(`designation.ilike.%${term}%,cfc.ilike.${term}%`);
    }
    const { data, count } = await query
      .order("cfc", { ascending: true, nullsFirst: false })
      .order("designation")
      .order("id")
      .range(from, from + PAGE - 1);
    if (from === 0) total = count;
    items.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }

  // Toute la bibliothèque, sans la recherche : nombre de prix et premier prix pour l'aperçu de la mise à jour.
  const { data: firstItems, count: libraryCount } = await supabase
    .from("price_items")
    .select("designation, unit_price", { count: "exact" })
    .eq("company_id", company.id)
    .order("cfc", { ascending: true, nullsFirst: false })
    .order("designation")
    .order("id")
    .limit(1);

  const listHref = `/entreprises/${company.id}/prix`;

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={{ href: `/entreprises/${company.id}`, label: company.name }}
        title="Bibliothèque de prix"
        description="Vos prix unitaires, utilisés par l'aide au chiffrage et les devis sur plans."
      />

      <Panel
        title="Importer une liste de prix"
        description="Fichier Excel (.xlsx) ou CSV avec les colonnes « CFC », « Désignation », « Unité » et « Prix unitaire », plus « Notes » si vous le souhaitez (la ligne d'en-tête peut être précédée d'un titre). 5 Mo au maximum."
      >
        <ImportForm companyId={company.id} />
      </Panel>

      {libraryCount ? (
        <Panel
          title="Mettre à jour tous les prix"
          description="Appliquez une variation en pour cent à toute la bibliothèque, par exemple une fois par an. Les devis déjà établis gardent leurs prix."
        >
          <IndexForm companyId={company.id} count={libraryCount} first={firstItems?.[0] ?? null} />
        </Panel>
      ) : null}

      <Panel
        title="Prix unitaires"
        description={
          total
            ? `${formatCount(total)} prix${search ? ` pour « ${search} »` : ""}, triés par code CFC.`
            : search
              ? `Aucun prix pour « ${search} ».`
              : "Ajoutez vos prix un par un ou importez votre liste."
        }
        flush
      >
        <AddPriceItemForm
          action={addPriceItem.bind(null, company.id)}
          toolbar={
            <form role="search" className="flex w-full min-w-0 items-center gap-2 sm:max-w-md">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
                <input
                  name="q"
                  type="search"
                  defaultValue={search}
                  placeholder="Désignation ou CFC"
                  aria-label="Chercher un prix"
                  className={cn(inputClass, "pl-9")}
                />
              </div>
              <Button type="submit">Chercher</Button>
              {search && (
                <Link href={listHref} className="inline-flex h-10 shrink-0 items-center rounded-control px-2 text-small font-medium text-accent hover:underline">
                  Effacer
                </Link>
              )}
            </form>
          }
        />

        {items.length === 0 ? (
          <EmptyState
            icon={search ? <SearchX aria-hidden /> : <Receipt aria-hidden />}
            title={search ? "Aucun prix ne correspond à la recherche" : "Aucun prix pour l'instant"}
            className="border-t border-line"
          >
            {search ? "Essayez un autre mot de la désignation ou un code CFC." : "Importez votre liste ci-dessus ou ajoutez les prix un par un."}
          </EmptyState>
        ) : (
          <div className="relative overflow-x-auto border-t border-line">
            {/* relative : le libellé sr-only (positionné en absolu) reste dans la zone qui défile.
                Téléphone : tableau affiché en blocs (voir PriceItemRow), sans en-tête de colonnes. */}
            <table className="w-full max-md:block md:min-w-[40rem]">
              <thead className="max-md:hidden">
                <tr className="border-b border-line text-left text-small whitespace-nowrap text-muted">
                  <th className="py-2.5 pr-3 pl-5 font-medium lg:pl-6">CFC</th>
                  <th className="px-3 py-2.5 font-medium">Désignation</th>
                  <th className="px-3 py-2.5 font-medium">Unité</th>
                  <th className="px-3 py-2.5 text-right font-medium">Prix unitaire CHF</th>
                  <th className="py-2.5 pr-5 pl-3 text-right font-medium lg:pr-6">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums max-md:block">
                {items.map((item) => (
                  <PriceItemRow key={item.id} item={item} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total != null && total > items.length && (
          <p className="border-t border-line px-5 pt-3 pb-1 text-small text-muted lg:px-6">
            Les {formatCount(items.length)} premiers sur {formatCount(total)} : affinez la recherche.
          </p>
        )}
      </Panel>
    </div>
  );
}
