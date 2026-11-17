import { ChevronDown, FileText } from "lucide-react";
import type { FileReport } from "@/dossiers/files";
import type { DossierExtraction } from "@/dossiers/schema";
import { Ligne } from "@/kit/ligne";
import { Repli } from "@/kit/repli";
import { SousTitreGroupe } from "@/kit/tuile";
import { relativeDateTime } from "@/lib/format";
import { DossierFiche } from "@/app/(app)/(coque)/projets/[id]/dossier-fiche";
import { DossierUpload } from "@/app/(app)/(coque)/projets/[id]/dossier-upload";

// « Le dossier d'appel d'offres » sur la page du chantier (lot 8, point 5) : le déposer (ou le remplacer) sans avoir encore
// choisi l'entreprise, le lire une fois lu par l'IA, puis choisir pour quelle entreprise faire l'aide au chiffrage : sa page de
// l'offre (bordereau, prix, pièces). Les pièces sont celles de la page de l'offre (DossierUpload, DossierFiche), telles quelles.

export type DossierLu = { status: string; updated_at: string; error: string | null; extraction: unknown; files: unknown } | null;

/** L'état du dossier en une phrase. */
export function phraseDossier(d: DossierLu, jour: string): string {
  // La zone de dépôt, juste dessous, dit déjà quoi déposer : ici, ce qui se passe ensuite (vu au navigateur, lot 8).
  if (!d) return "Pas encore déposé. Une fois déposé, l'IA le lit, puis l'aide au chiffrage se fait entreprise par entreprise.";
  if (d.status === "done") return `Lu ${relativeDateTime(d.updated_at, jour)}.`;
  if (d.status === "error") return d.error ? `La lecture a échoué : ${d.error}` : "La lecture a échoué : déposez-le à nouveau.";
  return "Lecture du dossier par l'IA en cours…";
}

export function DossierAppelOffres({
  projectId,
  dossier,
  jour,
  entreprises,
  noms,
  lienOffre,
}: {
  projectId: string;
  dossier: DossierLu;
  jour: string;
  /** Les entreprises proposées pour le chiffrage, dans l'ordre (entreprisesPourLeChiffrage). */
  entreprises: string[];
  noms: Map<string, string>;
  lienOffre: (companyId: string) => string;
}) {
  const lu = dossier?.status === "done" && dossier.extraction ? dossier : null;
  return (
    <Repli id="dossier" titre="Le dossier d'appel d'offres" apercu={!dossier ? "à déposer" : dossier.status === "done" ? "lu" : dossier.status === "error" ? "échec" : "en lecture"} ouvert={!dossier}>
      <p className="px-[18px] pb-2 text-courant text-encre-2" data-dossier-etat>
        {phraseDossier(dossier, jour)}
      </p>
      {lu && (
        <details className="group/fiche mx-[18px] mb-2 rounded-tuile bg-carte-2 px-3.5 py-1">
          {/* Le chevron dit qu'elle se replie (vu au navigateur, lot 8 : sans lui, rien n'indiquait qu'on pouvait la fermer). */}
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-courant font-bold [&::-webkit-details-marker]:hidden">
            Ce que dit le dossier
            <ChevronDown aria-hidden className="size-5 shrink-0 text-encre-2 transition-transform group-open/fiche:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="pb-3">
            <DossierFiche fiche={lu.extraction as DossierExtraction} files={(lu.files ?? []) as FileReport[]} today={jour} />
          </div>
        </details>
      )}
      <div className="px-[18px] pb-3">
        <DossierUpload projectId={projectId} replace={Boolean(dossier)} />
      </div>
      {entreprises.length > 0 && (
        <section aria-label="L'aide au chiffrage" className="border-t border-filet pt-1">
          <SousTitreGroupe className="pt-2">L&apos;aide au chiffrage, pour quelle entreprise ?</SousTitreGroupe>
          {entreprises.map((cid) => (
            <Ligne key={cid} href={lienOffre(cid)} pastille={<FileText />} titre={noms.get(cid) ?? "Entreprise"} sousTitre="Son bordereau, ses prix, ses pièces" fleche />
          ))}
        </section>
      )}
    </Repli>
  );
}
