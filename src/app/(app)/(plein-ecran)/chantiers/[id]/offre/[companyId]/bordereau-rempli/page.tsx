import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { communePropre } from "@/chantiers/chantiers";
import { confirmationLue } from "@/estimates/apercu";
import type { ApercuLu } from "@/estimates/bordereau-serveur";
import { echecDuChiffrage, lireDelaiDuChiffrage, texteDuChiffrage } from "@/estimates/reservation";
import { proposerRelance } from "@/offres/bordereau-ecran";
import { RAISONS } from "@/estimates/remplir";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { lireApercuDuBordereau, lireCompteRenduDuBordereau } from "@/app/(app)/_bordereau/actions";
import { EcranBordereau } from "./ecran-bordereau";

// « Voici où iront vos prix » (lot 4, étapes 11 et 12 ; décision du patron : il confirme d'abord, feuille par feuille, rien
// n'est rempli sans son oui). Sans feuille demandée, la page lit d'abord le compte rendu seul (un seul remplissage de la série) ;
// s'il dit qu'une feuille attend sa réponse, elle lit l'aperçu (lireApercuDuBordereau) pour la montrer. Le fichier ne se
// fabrique qu'au clic, par la route du développeur (?lu=, le jeton du compte rendu).

export const metadata: Metadata = { title: "Le bordereau rempli" };

/** Le compte rendu demande d'abord une réponse (ou une nouvelle) : l'aperçu doit être montré. */
const attendUneReponse = (raison: string | null) =>
  Boolean(raison && (raison === RAISONS.aConfirmer || raison === RAISONS.apercuChange || raison.startsWith("Répondez pour la feuille")));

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
  const [{ data: estimation }, { data: offre }, { data: projet }, delaiLu] = await Promise.all([
    supabase.from("estimates").select("id, status, file_name, error, updated_at, reserve_le, lecture, confirmation").eq("project_id", id).eq("company_id", companyId).maybeSingle(),
    supabase.from("offer_drafts").select("depose_le").eq("project_id", id).eq("company_id", companyId).eq("kind", "offre").maybeSingle(),
    supabase.from("projects").select("commune, title").eq("id", id).maybeSingle(),
    lireDelaiDuChiffrage(supabase),
  ]);
  if (!projet) notFound();
  const offreHref = `/chantiers/${id}/offre/${companyId}`;
  const lieu = communePropre(projet.commune) || "L'offre";
  const base = { projectId: id, companyId, offreHref, lieu, deposee: Boolean(offre?.depose_le) };
  if (!estimation) {
    return <EcranBordereau d={{ ...base, sorte: "absent", raison: "Le bordereau n'est pas encore chiffré : déposez la série de prix sur la page de l'offre." }} />;
  }
  const travail = `/api/estimations/${estimation.id}/xlsx`;
  if (estimation.status !== "done") {
    // L'état vrai (en cours, bloqué, échec), jamais « pas encore chiffré » ; le délai de la base, jamais nul (15 minutes sinon).
    const texte = texteDuChiffrage(estimation, delaiLu ?? 15 * 60_000) ?? "Le chiffrage n'est pas terminé.";
    // Un échec qu'une relance ne guérit pas : ce qu'il faut faire à la place, jamais « Relancer » (echecDuChiffrage).
    const echec = echecDuChiffrage(estimation);
    const raison = echec && !echec.relancable && echec.aFaire ? `${echec.phrase} ${echec.aFaire}` : texte;
    return <EcranBordereau d={{ ...base, sorte: "absent", titre: "Le chiffrage n'est pas prêt", raison, relancer: proposerRelance(!base.deposee && !/en cours/i.test(texte), echec) }} />;
  }
  const demandee = Number(Array.isArray(recherche.feuille) ? recherche.feuille[0] : recherche.feuille);
  const feuilleDemandee = Number.isInteger(demandee) && demandee > 0 ? demandee : null;
  const commun = { ...base, sorte: "apercu" as const, estimateId: estimation.id, travail, feuilleDemandee };
  // Sans feuille demandée : le compte rendu seul, quand chaque feuille a sa réponse (un seul appel).
  if (!feuilleDemandee) {
    const cr = await lireCompteRenduDuBordereau(estimation.id);
    const pret = !("error" in cr) && !(cr.mis.length === 0 && attendUneReponse(cr.raison));
    if (pret) {
      const confirmation = confirmationLue(estimation.confirmation);
      const reponses = confirmation?.feuilles ?? [];
      return <EcranBordereau d={{ ...commun, lu: null, compteRendu: cr, reponses, feuillesNommees: reponses.map((r) => ({ rang: r.rang, nom: r.nom, lettre: null })) }} />;
    }
    // Une feuille attend sa réponse : l'aperçu (une offre déposée y voit le compte rendu incomplet, en lecture seule).
    const lu = await lireApercuDuBordereau(estimation.id);
    if ("error" in lu) return <EcranBordereau d={{ ...base, sorte: "absent", raison: lu.error, travail }} />;
    return <EcranBordereau d={{ ...commun, lu, compteRendu: null, reponses: lu.reponses, feuillesNommees: nommees(lu) }} />;
  }
  const lu = await lireApercuDuBordereau(estimation.id);
  if ("error" in lu) return <EcranBordereau d={{ ...base, sorte: "absent", raison: lu.error, travail }} />;
  return <EcranBordereau d={{ ...commun, lu, compteRendu: null, reponses: lu.reponses, feuillesNommees: nommees(lu) }} />;
}

/** Les feuilles qui demandent une réponse, avec la lettre de leur colonne du prix. */
function nommees(lu: ApercuLu) {
  return lu.apercu.feuilles.filter((f) => f.lue && f.remplissable).map((f) => ({ rang: f.rang, nom: f.nom, lettre: f.prix?.lettre ?? null }));
}
