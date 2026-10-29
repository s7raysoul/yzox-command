import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { PageHeader } from "../../../page-header";
import { addPriceItem } from "./actions";
import { ImportForm } from "./import-form";
import { AddPriceItemForm, PriceItemRow } from "./price-item-row";

const PAGE = 1000;
const MAX_ITEMS = 10_000;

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
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();

  const { data: company } = await supabase.from("companies").select("id, name").eq("id", id).maybeSingle();
  if (!company) notFound();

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

  return (
    <div className="space-y-6">
      <Link href={`/entreprises/${company.id}`} className="text-sm font-medium text-accent hover:underline">
        ← Fiche de l&apos;entreprise
      </Link>
      <PageHeader
        eyebrow={company.name}
        title="Bibliothèque de prix"
        description={
          total
            ? `${total} prix unitaire${total > 1 ? "s" : ""}${search ? " correspondant à la recherche" : ""} · utilisés par l'aide au chiffrage des appels d'offres`
            : "Vos prix unitaires, utilisés par l'aide au chiffrage des appels d'offres."
        }
      />

      <section className="space-y-3 rounded-2xl border border-line bg-surface p-5">
        <div>
          <h2 className="font-semibold">Importer une liste de prix</h2>
          <p className="mt-1 text-sm text-muted">
            Fichier Excel (.xlsx) ou CSV avec les colonnes « CFC », « Désignation », « Unité » et « Prix unitaire » (la ligne d&apos;en-tête peut
            être précédée d&apos;un titre). 5 Mo au maximum.
          </p>
        </div>
        <ImportForm companyId={company.id} />
      </section>

      <section className="min-w-0 space-y-4 rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-semibold">Prix unitaires</h2>
          <form role="search" className="flex w-full max-w-sm min-w-0 gap-2 sm:w-auto">
            <input
              name="q"
              type="search"
              defaultValue={search}
              placeholder="Désignation ou CFC"
              aria-label="Chercher un prix"
              className="min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none"
            />
            <button type="submit" className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2">
              Chercher
            </button>
          </form>
        </div>

        <AddPriceItemForm action={addPriceItem.bind(null, company.id)} />

        {items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong p-6 text-center text-sm text-muted">
            {search ? "Aucun prix ne correspond à la recherche." : "Aucun prix pour l'instant : importez votre liste ou ajoutez les prix un par un."}
          </p>
        ) : (
          <div className="relative overflow-x-auto">
            {/* relative : le libellé sr-only (positionné en absolu) reste dans la zone qui défile. */}
            <table className="w-full min-w-[46rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs whitespace-nowrap text-muted">
                  <th className="py-2.5 pr-2 font-medium">CFC</th>
                  <th className="px-2 py-2.5 font-medium">Désignation</th>
                  <th className="px-2 py-2.5 font-medium">Unité</th>
                  <th className="px-2 py-2.5 text-right font-medium">Prix unitaire CHF</th>
                  <th className="py-2.5 pl-2 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {items.map((item) => (
                  <PriceItemRow key={item.id} item={item} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total != null && total > items.length && (
          <p className="text-xs text-muted">Les {items.length} premiers sur {total} : affinez la recherche.</p>
        )}
      </section>
    </div>
  );
}
