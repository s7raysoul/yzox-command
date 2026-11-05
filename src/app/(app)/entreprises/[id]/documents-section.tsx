import { CalendarCheck2, CalendarClock, FolderOpen, Paperclip } from "lucide-react";
import { Fragment } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel } from "@/components/ui/panel";
import { documentStatus, statusLabel, type DocumentStatusKind } from "@/documents/status";
import { DOC_TYPES, docTypeShort } from "@/documents/types";
import { requireUser } from "@/lib/auth";
import { shortDate, todayZurich } from "@/lib/format";
import { DocumentRowActions } from "./document-row-actions";
import { DocumentUpload } from "./document-upload";

// Expiré : le document sort du dossier (jaune biffé), ce n'est pas une erreur à corriger.
const STATUS_TONES: Record<DocumentStatusKind, BadgeTone> = { valide: "success", bientot: "warning", expire: "sorti", sans_date: "neutral" };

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
    <Panel
      id="documents"
      title="Dossier administratif"
      description={
        documents.length === 0
          ? "Attestations de l'entreprise (AVS, SUVA, impôts…), signalées à l'IA pour la liste des pièces des offres."
          : `${documents.length} document${documents.length > 1 ? "s" : ""}${toRenew > 0 ? `, dont ${toRenew} à renouveler` : ""}. Une alerte s'affiche sur l'accueil 30 jours avant l'échéance.`
      }
      flush
    >
      {documents.length === 0 ? (
        <EmptyState icon={<FolderOpen aria-hidden />} title="Aucun document" className="pb-6">
          Ajoutez les attestations valables : l&apos;IA les cite dans la liste des pièces des offres.
        </EmptyState>
      ) : (
        <ul className="border-t border-line">
          {groups
            .filter((g) => g.documents.length > 0)
            .map((g) => (
              <Fragment key={g.code}>
                <li className="border-b border-line bg-surface-2 px-5 py-2 lg:px-6">
                  <h3 className="font-sans text-small font-medium text-fg-2">{g.label}</h3>
                </li>
                {g.documents.map((d) => (
                  <li key={d.id} className="flex flex-col gap-3 border-b border-line px-5 py-3.5 last:border-b-0 sm:flex-row sm:items-start lg:px-6">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                        <p className="min-w-0 truncate font-medium text-fg">{d.label ?? docTypeShort(d.doc_type)}</p>
                        <Badge tone={STATUS_TONES[d.status.kind]} dot>
                          {statusLabel(d.status)}
                        </Badge>
                      </div>
                      <Meta className="mt-1">
                        <MetaItem icon={<Paperclip aria-hidden />} title={d.file_name}>
                          {d.file_name}
                        </MetaItem>
                        {d.issued_on && (
                          <MetaItem icon={<CalendarCheck2 aria-hidden />} className="tabular-nums">
                            Délivré le {shortDate(d.issued_on)}
                          </MetaItem>
                        )}
                        <MetaItem icon={<CalendarClock aria-hidden />} className="tabular-nums">
                          {!d.expires_on
                            ? "Sans échéance"
                            : d.status.kind === "expire"
                              ? `Échu le ${shortDate(d.expires_on)}`
                              : `Valable jusqu'au ${shortDate(d.expires_on)}`}
                        </MetaItem>
                      </Meta>
                      {d.notes && <p className="mt-1.5 line-clamp-2 text-small text-fg-2">{d.notes}</p>}
                    </div>
                    <DocumentRowActions documentId={d.id} name={d.label ?? d.file_name} />
                  </li>
                ))}
              </Fragment>
            ))}
        </ul>
      )}

      <div className="space-y-3 border-t border-line px-5 pt-4 pb-3 lg:px-6">
        {documents.length > 0 && missing.length > 0 && (
          <p className="text-small text-muted">Pas encore de document : {missing.map((g) => g.short).join(", ")}.</p>
        )}
        <DocumentUpload companyId={companyId} />
      </div>
    </Panel>
  );
}
