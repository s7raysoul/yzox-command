import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { communePropre } from "@/chantiers/chantiers";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { lireApercuDuBordereau, lireCompteRenduDuBordereau } from "@/app/(app)/_bordereau/actions";
import { EcranBordereau } from "./ecran-bordereau";

// « Voici où iront vos prix » (lot 4, étape 11 ; décision du patron : il confirme d'abord, feuille par feuille, rien n'est
// rempli sans son oui). La page lit l'aperçu du bordereau (lireApercuDuBordereau, le développeur) et, quand chaque feuille a
// sa réponse, le compte rendu (lireCompteRenduDuBordereau) ; l'écran confirme une feuille à la fois (confirmerFeuille) et
// télécharge le fichier par la route du développeur (?lu=, le jeton du compte rendu).

export const metadata: Metadata = { title: "Le bordereau rempli" };

export default async function BordereauRempliPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; companyId: string }>;
  searchParams: Promise<{ feuille?: string | string[] }>;
}) {
  const [{ id, companyId }, recherche] = await Promise.all([params, searchParams]);
  if (!UUID_RE.test(id) || !UUID_RE.test(companyId)) notFound();
  const { supabase } = await requireUser();
  const [{ data: estimation }, { data: offre }, { data: projet }] = await Promise.all([
    supabase.from("estimates").select("id, status, file_name").eq("project_id", id).eq("company_id", companyId).maybeSingle(),
    supabase.from("offer_drafts").select("depose_le").eq("project_id", id).eq("company_id", companyId).eq("kind", "offre").maybeSingle(),
    supabase.from("projects").select("commune, title").eq("id", id).maybeSingle(),
  ]);
  if (!projet) notFound();
  const offreHref = `/chantiers/${id}/offre/${companyId}`;
  const lieu = communePropre(projet.commune) || "L'offre";
  const base = { projectId: id, companyId, offreHref, lieu, deposee: Boolean(offre?.depose_le) };
  if (!estimation || estimation.status !== "done") {
    return <EcranBordereau d={{ ...base, sorte: "absent", raison: "Le bordereau n'est pas encore chiffré : déposez la série de prix sur la page de l'offre." }} />;
  }
  const lu = await lireApercuDuBordereau(estimation.id);
  const travail = `/api/estimations/${estimation.id}/xlsx`;
  if ("error" in lu) return <EcranBordereau d={{ ...base, sorte: "absent", raison: lu.error, travail }} />;
  // Le compte rendu : seulement quand chaque feuille a sa réponse (sinon la route le refuserait aussi).
  const compteRendu = lu.pret ? await lireCompteRenduDuBordereau(estimation.id) : null;
  const demandee = Number(Array.isArray(recherche.feuille) ? recherche.feuille[0] : recherche.feuille);
  return (
    <EcranBordereau
      d={{
        ...base,
        sorte: "apercu",
        estimateId: estimation.id,
        travail,
        lu,
        compteRendu,
        feuilleDemandee: Number.isInteger(demandee) && demandee > 0 ? demandee : null,
      }}
    />
  );
}
