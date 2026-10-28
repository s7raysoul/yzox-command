import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { CFC_LABELS } from "@/lib/referentiels";
import { PageHeader } from "../page-header";

export default async function CompaniesPage() {
  const { supabase } = await requireUser();
  const { data: companies } = await supabase
    .from("companies")
    .select("id, name, activity_description, cfc_codes, cantons, is_active")
    .order("name");

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Votre groupe" title="Entreprises" description="Métiers, zones et coordonnées utilisés pour trier les projets et rédiger les offres.">
        <Link
          href="/entreprises/nouvelle"
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover"
        >
          Ajouter une entreprise
        </Link>
      </PageHeader>

      {companies && companies.length > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {companies.map((c) => (
            <li key={c.id}>
              <Link
                href={`/entreprises/${c.id}`}
                className="block h-full rounded-2xl border border-line bg-surface p-5 hover:border-accent"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold">{c.name}</h2>
                  {!c.is_active && (
                    <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">Inactive</span>
                  )}
                </div>
                {c.activity_description && (
                  <p className="mt-1 line-clamp-2 text-sm text-muted">{c.activity_description}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.cfc_codes.map((code) => (
                    <span key={code} className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
                      {CFC_LABELS[code] ?? `CFC ${code}`}
                    </span>
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted">{c.cantons.join(" · ")}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center text-muted">
          Aucune entreprise pour l&apos;instant.
        </p>
      )}
    </div>
  );
}
