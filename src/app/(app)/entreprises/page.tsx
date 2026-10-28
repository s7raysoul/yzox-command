import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { CFC_LABELS } from "@/lib/referentiels";

export default async function CompaniesPage() {
  const { supabase } = await requireUser();
  const { data: companies } = await supabase
    .from("companies")
    .select("id, name, activity_description, cfc_codes, cantons, is_active")
    .order("name");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Entreprises</h1>
        <Link
          href="/entreprises/nouvelle"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Ajouter une entreprise
        </Link>
      </div>

      {companies && companies.length > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {companies.map((c) => (
            <li key={c.id}>
              <Link
                href={`/entreprises/${c.id}`}
                className="block h-full rounded-2xl border border-slate-200 bg-white p-5 hover:border-amber-400"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold">{c.name}</h2>
                  {!c.is_active && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Inactive</span>
                  )}
                </div>
                {c.activity_description && (
                  <p className="mt-1 line-clamp-2 text-sm text-slate-600">{c.activity_description}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.cfc_codes.map((code) => (
                    <span key={code} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                      {CFC_LABELS[code] ?? `CFC ${code}`}
                    </span>
                  ))}
                </div>
                <p className="mt-3 text-xs text-slate-500">{c.cantons.join(" · ")}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
          Aucune entreprise pour l&apos;instant.
        </p>
      )}
    </div>
  );
}
