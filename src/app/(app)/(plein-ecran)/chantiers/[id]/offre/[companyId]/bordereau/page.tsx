import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { EstimatePosition } from "@/estimates/positions";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { postesVus } from "@/offres/bordereau";
import { EstimateTable } from "@/app/(app)/(coque)/projets/[id]/estimate-table";

// Tous les postes du bordereau (lot 4) : le tableau de l'aide au chiffrage, tel quel (prix modifiables pour cette offre
// seulement, « seulement les postes sans prix », feuille de travail). Au téléphone il défile dans son cadre ; c'est sur
// ordinateur qu'on chiffre cent postes.

export const metadata: Metadata = { title: "Le bordereau" };

export default async function BordereauPage({ params }: { params: Promise<{ id: string; companyId: string }> }) {
  const { id, companyId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(companyId)) notFound();
  const { supabase } = await requireUser();
  const [{ data }, { data: offre }] = await Promise.all([
    supabase.from("estimates").select("*").eq("project_id", id).eq("company_id", companyId).eq("status", "done").order("updated_at", { ascending: false }).limit(1),
    supabase.from("offer_drafts").select("depose_le").eq("project_id", id).eq("company_id", companyId).eq("kind", "offre").maybeSingle(),
  ]);
  // L'offre déposée : la base refuse toute modification du chiffrage ; le tableau se lit seulement.
  const fige = Boolean(offre?.depose_le);
  const e = data?.[0];
  if (!e) notFound();
  const postes = postesVus((e.positions ?? []) as unknown as EstimatePosition[]);
  return (
    // Sur ordinateur, la largeur de la page de l'offre : le tableau (896 px au moins) tient sans défiler de côté (vu au
    // navigateur, étape 15 : dans la colonne de 760 px, « Total CHF » et « Confiance » étaient coupés à 1440).
    <div className="lg:relative lg:left-1/2 lg:w-[min(1180px,calc(100vw-var(--menu-largeur,0px)-56px))] lg:-translate-x-1/2">
      <EnTeteSousPage retour={{ href: `/chantiers/${id}/offre/${companyId}`, label: "l'offre" }} titre="Le bordereau" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{`${postes.length} postes`}</h1>
        <p className="mt-1.5 text-second text-encre-2">
          {fige ? "Offre déposée : le chiffrage ne se modifie plus. Annulez le dépôt pour le changer." : "Un prix changé ici ne vaut que pour cette offre : votre bibliothèque de prix ne change pas."}
        </p>
      </div>
      {/* Le tableau de l'ancienne fiche écrit en 12 et 13 px : ici, rien sous 14 px (étape 7). */}
      <fieldset
        disabled={fige}
        className={fige ? "lecture-seule au-moins-14 min-w-0 px-3 pt-4" : "au-moins-14 min-w-0 px-3 pt-4"}
      >
        <EstimateTable
          estimateId={e.id}
          updatedAt={e.updated_at}
          total={e.total}
          // Comme sur l'offre : chaque prix gardé en quittant sa case (relecture finale du lot 4).
          gardeEnQuittant={fige ? undefined : { compteRenduHref: `/chantiers/${id}/offre/${companyId}/bordereau-rempli` }}
          rows={postes.map((p) => ({ cle: p.cle, row: p.row, position: p.position, designation: p.designation, context: null, quantity: p.quantity, unit: p.unit, itemLabel: p.itemLabel, unitPrice: p.unitPrice, total: p.total, confidence: p.confidence, note: null, edited: p.edited }))}
        />
      </fieldset>
    </div>
  );
}
