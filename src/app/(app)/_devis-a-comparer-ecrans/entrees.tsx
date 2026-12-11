import { Scale } from "lucide-react";
import { Carte, LienCarte } from "@/kit/carte";
import { getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { shortDate, todayZurich } from "@/lib/format";
import { devisDeLArchitecte, devisDuChantier } from "./appels";
import { adresseDuDepot } from "./ecran";
import { LigneDevisRecu, verdictDuDevis } from "./ligne-devis-recu";

// Les entrées de « Devis à comparer » sur les fiches (administrateurs seulement : la page qui les pose le vérifie).

/**
 * Sur la fiche d'un chantier : une carte, les devis reçus pour ce chantier (devisDuChantier : trois lectures de table simples,
 * aucune lourde ; un administrateur seulement, la page le vérifie), « Comparer un devis reçu » (relié à ce chantier d'office).
 */
export async function CarteDevisAComparerDuChantier({ projectId }: { projectId: string }) {
  const [devis, entreprises] = await Promise.all([devisDuChantier(projectId), getLectureEntreprises()]);
  const noms = new Map(entreprises.toutes.map((e) => [e.id, nomCourt(e)]));
  const aujourdhui = todayZurich();
  const liste = "error" in devis ? null : devis;
  return (
    <Carte titre="Devis d'une autre entreprise" compteur={liste?.length || undefined}>
      {liste === null ? (
        <p className="px-[18px] pb-1 text-courant text-encre-2">Les devis reçus de ce chantier n&apos;ont pas pu être lus.</p>
      ) : liste.length === 0 ? (
        <p className="px-[18px] pb-1 text-courant text-encre-2">L&apos;architecte vous a remis le devis d&apos;un concurrent ? Posez-le face à vos prix.</p>
      ) : (
        liste.map((d) => <LigneDevisRecu key={d.id} d={d} noms={noms} quand={shortDate(d.deposeLe, aujourdhui) ?? "récemment"} verdict={verdictDuDevis(d)} />)
      )}
      <LienCarte href={adresseDuDepot({ chantier: projectId })} className="justify-start gap-2">
        <Scale aria-hidden className="size-5 stroke-2" />
        Comparer un devis reçu
      </LienCarte>
    </Carte>
  );
}

/**
 * Sur la fiche d'un architecte : une carte, les devis à comparer qu'il a remis (devisDeLArchitecte : trois lectures de table
 * simples, aucune lourde ; un administrateur seulement, la page le vérifie), et « Comparer un devis reçu » : le devis déposé
 * depuis cette fiche lui est relié, et le retour y ramène.
 */
export async function CarteDevisAComparerDeLArchitecte({ architecteId }: { architecteId: string }) {
  const [devis, entreprises] = await Promise.all([devisDeLArchitecte(architecteId), getLectureEntreprises()]);
  const noms = new Map(entreprises.toutes.map((e) => [e.id, nomCourt(e)]));
  const aujourdhui = todayZurich();
  const liste = "error" in devis ? null : devis;
  return (
    <Carte titre="Devis d'une autre entreprise" compteur={liste?.length || undefined}>
      {liste === null ? (
        <p className="px-[18px] pb-1 text-courant text-encre-2">Les devis qu&apos;il a remis n&apos;ont pas pu être lus.</p>
      ) : liste.length === 0 ? (
        <p className="px-[18px] pb-1 text-courant text-encre-2">Il vous a remis le devis d&apos;un concurrent ? Posez-le face à vos prix.</p>
      ) : (
        liste.map((d) => <LigneDevisRecu key={d.id} d={d} noms={noms} quand={shortDate(d.deposeLe, aujourdhui) ?? "récemment"} verdict={verdictDuDevis(d)} />)
      )}
      <LienCarte href={adresseDuDepot({ depuis: `architecte:${architecteId}` })} className="justify-start gap-2">
        <Scale aria-hidden className="size-5 stroke-2" />
        Comparer un devis reçu
      </LienCarte>
    </Carte>
  );
}
