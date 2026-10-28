import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import type { OfferContent } from "@/offers/draft";
import { PrepareButton } from "./prepare-button";

const STATUS_LABELS: Record<string, string> = { brouillon: "Brouillon", pret: "Prêt à envoyer", envoye: "Envoyé" };

export default async function ToValidatePage() {
  const { supabase } = await requireUser();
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">À valider</h1>
          <p className="mt-1 text-sm text-slate-500">
            Relisez chaque brouillon, complétez le destinataire puis « Valider et envoyer ». Rien ne part sans votre clic.
          </p>
        </div>
        <PrepareButton />
      </div>

      {pending && pending.length > 0 ? (
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {pending.map((d) => {
            const content = d.content as unknown as OfferContent;
            const missing = content.missing_info?.length ?? 0;
            const title = d.projects?.title ?? d.projects?.description ?? "Projet";
            return (
              <li key={d.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/projets/${d.project_id}/offre/${d.company_id}`} className="line-clamp-2 font-medium hover:text-amber-700 hover:underline">
                    {title}
                  </Link>
                  <p className="text-sm text-slate-500">
                    {[d.companies?.name, d.kind === "offre" ? "Offre" : "Prise de contact", d.projects?.commune, d.projects?.canton]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p className="text-sm">
                    {d.recipient_email ? (
                      <span className="text-slate-700">À : {d.recipient_email}</span>
                    ) : (
                      <span className="text-amber-700">Destinataire à compléter</span>
                    )}
                    {missing > 0 && <span className="ml-3 text-amber-700">{missing} information{missing > 1 ? "s" : ""} à compléter</span>}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-sm">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{STATUS_LABELS[d.status]}</span>
                  <Link
                    href={`/projets/${d.project_id}/offre/${d.company_id}`}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50"
                  >
                    Relire
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
          Rien à valider pour l&apos;instant. Cliquez sur « Préparer les brouillons de la semaine ».
        </p>
      )}

      {sent && sent.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Envoyés récemment</h2>
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white text-sm">
            {sent.map((d) => (
              <li key={d.id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
                <Link href={`/projets/${d.project_id}/offre/${d.company_id}`} className="hover:underline">
                  {d.projects?.title ?? d.projects?.description} — {d.companies?.name}
                </Link>
                <span className="text-slate-500">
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
