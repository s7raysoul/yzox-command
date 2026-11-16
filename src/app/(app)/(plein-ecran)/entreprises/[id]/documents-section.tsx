import { FileText, FolderOpen } from "lucide-react";
import Link from "next/link";
import { EtatVide } from "@/kit/etat-vide";
import { PastilleRonde } from "@/kit/ligne";
import { Pastille, type TonPastille } from "@/kit/pastille";
import { Repli } from "@/kit/repli";
import { SousTitreGroupe } from "@/kit/tuile";
import { documentStatus, statusLabel, type DocumentStatusKind } from "@/documents/status";
import { DOC_TYPES, docTypeShort } from "@/documents/types";
import { requireUser } from "@/lib/auth";
import { shortDate, todayZurich } from "@/lib/format";
import { DocumentRowActions } from "./document-row-actions";
import { DocumentUpload } from "./document-upload";

// Bientôt échu : orangé (un geste à faire) ; échu : neutre (il sort du dossier, ce n'est pas une erreur).
const TONS: Record<DocumentStatusKind, TonPastille> = { valide: "action", bientot: "presse", expire: "neutre", sans_date: "neutre" };

/**
 * Documents de l'entreprise (lot 7b) : toutes les pièces déposées, rangées par sorte, avec leur échéance ; télécharger,
 * supprimer, ajouter. Les attestations demandées dans les offres se déposent aussi depuis la carte de l'entreprise : même dépôt,
 * mêmes fichiers. Le nombre du bloc vient de la même lecture que la liste.
 */
export async function DocumentsSection({ companyId, carteHref }: { companyId: string; carteHref: string }) {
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
    <Repli id="documents" titre="Documents" apercu={toRenew > 0 ? `${toRenew} à renouveler` : documents.length || "aucun"}>
      <p className="px-[18px] pb-2 text-second text-encre-2">
        Les attestations (AVS, SUVA, impôts…) jointes aux offres. Une alerte vient sur l&apos;accueil un mois avant l&apos;échéance. Celles que
        demandent les offres sont aussi sur{" "}
        <Link href={carteHref} className="font-bold text-action-texte underline">
          la carte de l&apos;entreprise
        </Link>
        .
      </p>
      {documents.length === 0 ? (
        <EtatVide icone={FolderOpen} titre="Pas encore de document">
          Ajoutez les attestations valables : elles sont citées dans la liste des pièces des offres.
        </EtatVide>
      ) : (
        groups
          .filter((g) => g.documents.length > 0)
          .map((g) => (
            <section key={g.code} aria-label={g.label}>
              <SousTitreGroupe className="pt-3">{g.label}</SousTitreGroupe>
              {g.documents.map((d) => (
                <div key={d.id} className="flex flex-col gap-2 px-[18px] py-2.5">
                  <div className="flex items-start gap-3.5">
                    <PastilleRonde className="mt-0.5">
                      <FileText />
                    </PastilleRonde>
                    <div className="min-w-0 flex-1">
                      <p className="text-courant leading-[1.3] font-semibold [overflow-wrap:anywhere]">{d.label ?? docTypeShort(d.doc_type)}</p>
                      <p className="mt-0.5 text-second text-encre-2 [overflow-wrap:anywhere]">
                        {[
                          !d.expires_on ? "Sans échéance" : d.status.kind === "expire" ? `Échu le ${shortDate(d.expires_on)}` : `Valable jusqu'au ${shortDate(d.expires_on)}`,
                          d.issued_on && `délivré le ${shortDate(d.issued_on)}`,
                          d.file_name,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                      {d.notes && <p className="mt-0.5 line-clamp-2 text-second text-encre-2">{d.notes}</p>}
                      <Pastille ton={TONS[d.status.kind]} className="mt-1.5">
                        {statusLabel(d.status)}
                      </Pastille>
                    </div>
                  </div>
                  <DocumentRowActions documentId={d.id} name={d.label ?? d.file_name} />
                </div>
              ))}
            </section>
          ))
      )}
      <div className="space-y-3 border-t border-filet px-[18px] pt-3 pb-2">
        {documents.length > 0 && missing.length > 0 && <p className="text-second text-encre-2">Pas encore de document : {missing.map((g) => g.short).join(", ")}.</p>}
        <DocumentUpload companyId={companyId} />
      </div>
    </Repli>
  );
}
