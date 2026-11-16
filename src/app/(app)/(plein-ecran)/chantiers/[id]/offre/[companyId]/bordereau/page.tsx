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
  const { data } = await supabase.from("estimates").select("*").eq("project_id", id).eq("company_id", companyId).eq("status", "done").order("updated_at", { ascending: false }).limit(1);
  const e = data?.[0];
  if (!e) notFound();
  const postes = postesVus((e.positions ?? []) as unknown as EstimatePosition[]);
  return (
    <>
      <EnTeteSousPage retour={{ href: `/chantiers/${id}/offre/${companyId}`, label: "l'offre" }} titre="Le bordereau" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{`${postes.length} postes`}</h1>
        <p className="mt-1.5 text-second text-encre-2">Un prix changé ici ne vaut que pour cette offre : votre bibliothèque de prix ne change pas.</p>
      </div>
      <div className="px-3 pt-4">
        <EstimateTable
          estimateId={e.id}
          updatedAt={e.updated_at}
          total={e.total}
          rows={postes.map((p) => ({ row: p.row, position: p.position, designation: p.designation, context: null, quantity: p.quantity, unit: p.unit, itemLabel: p.itemLabel, unitPrice: p.unitPrice, total: p.total, confidence: p.confidence, note: null, edited: p.edited }))}
        />
      </div>
    </>
  );
}
