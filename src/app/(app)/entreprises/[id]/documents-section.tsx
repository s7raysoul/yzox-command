import { STATUS_BADGE, documentStatus, statusLabel } from "@/documents/status";
import { DOC_TYPES, docTypeShort } from "@/documents/types";
import { requireUser } from "@/lib/auth";
import { formatDate, todayZurich } from "@/lib/format";
import { DocumentRowActions } from "./document-row-actions";
import { DocumentUpload } from "./document-upload";

/** Dossier administratif d'une entreprise : attestations classées par type, avec leur échéance. */
export async function DocumentsSection({ companyId }: { companyId: string }) {
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("company_documents")
    .select("id, doc_type, label, file_name, issued_on, expires_on, notes")
    .eq("company_id", companyId)
    .order("expires_on", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(500);
  const today = todayZurich();
  const documents = (data ?? []).map((d) => ({ ...d, status: documentStatus(d.expires_on, today) }));

  const groups = DOC_TYPES.map((t) => ({ ...t, documents: documents.filter((d) => d.doc_type === t.code) }));
  const missing = groups.filter((g) => g.code !== "autre" && g.documents.length === 0);
  const toRenew = documents.filter((d) => d.status.kind === "bientot" || d.status.kind === "expire").length;

  return (
    <section id="documents" className="scroll-mt-28 space-y-4 lg:scroll-mt-6 rounded-2xl border border-line bg-surface p-5">
      <div className="space-y-1">
        <h2 className="font-semibold">Dossier administratif</h2>
        <p className="text-sm text-muted">
          {documents.length === 0
            ? "Aucun document. Les attestations valables sont signalées à l'IA pour la liste des pièces des offres."
            : `${documents.length} document${documents.length > 1 ? "s" : ""}${toRenew > 0 ? ` · ${toRenew} à renouveler` : ""}. Une alerte s'affiche sur le tableau de bord 30 jours avant l'échéance.`}
        </p>
      </div>

      {groups
        .filter((g) => g.documents.length > 0)
        .map((g) => (
          <div key={g.code} className="min-w-0">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{g.label}</h3>
            <ul className="divide-y divide-line">
              {g.documents.map((d) => (
                <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-[1_1_14rem]">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <p className="min-w-0 truncate font-medium">{d.label ?? docTypeShort(d.doc_type)}</p>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[d.status.kind]}`}>
                        {statusLabel(d.status)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-muted">{d.file_name}</p>
                    <p className="text-xs text-muted">
                      {[
                        d.issued_on && `Délivré le ${formatDate(d.issued_on)}`,
                        !d.expires_on
                          ? "Sans échéance"
                          : d.status.kind === "expire"
                            ? `Échu le ${formatDate(d.expires_on)}`
                            : `Valable jusqu'au ${formatDate(d.expires_on)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {d.notes && <p className="mt-1 line-clamp-2 text-xs text-fg-2">{d.notes}</p>}
                  </div>
                  <DocumentRowActions documentId={d.id} name={d.label ?? d.file_name} />
                </li>
              ))}
            </ul>
          </div>
        ))}

      {documents.length > 0 && missing.length > 0 && (
        <p className="text-xs text-muted">Pas encore de document : {missing.map((g) => g.short).join(", ")}.</p>
      )}

      <DocumentUpload companyId={companyId} />
    </section>
  );
}
