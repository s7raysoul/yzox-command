import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { EstimatePosition } from "@/estimates/positions";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { postesVus } from "@/offres/bordereau";
import { texteAChiffrer } from "@/offres/bordereau-ecran";
import { PostesSansPrix } from "@/app/(app)/_offre/postes-sans-prix";

// Les postes à chiffrer d'une offre, à part (étape 14, G6) : au téléphone, la page de l'offre ne les liste plus (6 500 px) ;
// elle garde une ligne qui mène ici avec leur nombre. Les prix se tapent ici ; chacun se garde en quittant sa case (dernier
// tour du lot 4, enregistrerPrix).

export const metadata: Metadata = { title: "Postes à chiffrer" };

export default async function PostesAChiffrerPage({ params }: { params: Promise<{ id: string; companyId: string }> }) {
  const { id, companyId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(companyId)) notFound();
  const { supabase } = await requireUser();
  const [{ data: estimation }, { data: offre }, { count: prixBibliotheque }] = await Promise.all([
    supabase.from("estimates").select("id, status, updated_at, positions").eq("project_id", id).eq("company_id", companyId).maybeSingle(),
    supabase.from("offer_drafts").select("depose_le").eq("project_id", id).eq("company_id", companyId).eq("kind", "offre").maybeSingle(),
    // Avec ou sans liste de prix : la phrase de tête n'est pas la même (jamais « rien d'équivalent dans votre bibliothèque »
    // pour une entreprise qui n'en a pas).
    supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", companyId),
  ]);
  const retour = { href: `/chantiers/${id}/offre/${companyId}`, label: "l'offre" };
  const sansPrix = estimation?.status === "done" ? postesVus((estimation.positions ?? []) as unknown as EstimatePosition[]).filter((p) => p.unitPrice === null) : [];
  const fige = Boolean(offre?.depose_le);
  return (
    <>
      <EnTeteSousPage retour={retour} titre="Postes à chiffrer" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{texteAChiffrer(sansPrix.length) ?? "Tous les postes ont un prix"}</h1>
        <p className="mt-1.5 text-second text-encre-2">
          {fige
            ? "Offre déposée : le chiffrage ne se modifie plus. Annulez le dépôt pour le changer."
            : (prixBibliotheque ?? 0) === 0
              ? "Aucune liste de prix pour cette entreprise : tapez le prix unitaire de chaque poste. Il ne vaut que pour cette offre, et se garde dès que vous quittez la case."
              : "Rien d'équivalent dans votre bibliothèque : tapez le prix unitaire. Il ne vaut que pour cette offre (votre bibliothèque ne change pas), et se garde dès que vous quittez la case."}
        </p>
      </div>
      <div className="px-3 pt-3">
        {/* Toujours là pour un chiffrage terminé : un prix gardé relit la page, et la liste de l'arrivée reste à l'écran. */}
        {estimation?.status === "done" && !fige && <PostesSansPrix estimateId={estimation.id} lu={estimation.updated_at} postes={sansPrix} compteRenduHref={`/chantiers/${id}/offre/${companyId}/bordereau-rempli`} />}
      </div>
    </>
  );
}
