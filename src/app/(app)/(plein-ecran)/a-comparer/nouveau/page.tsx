import type { Metadata } from "next";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { requireUser } from "@/lib/auth";
import { displayHeading } from "@/lib/sentence-case";
import { estAdministrateur } from "../../../_devis-a-comparer-ecrans/administrateur";
import { lireLePlafond } from "../../../_devis-a-comparer-ecrans/appels";
import { architecteDuDepot, estUnId, premier, retourDuDepot } from "../../../_devis-a-comparer-ecrans/ecran";
import { ReserveAuxAdministrateurs } from "../../../_devis-a-comparer-ecrans/reserve";
import { DepotDuDevis } from "./depot";

export const metadata: Metadata = { title: "Comparer un devis" };

// « Comparer un devis » (lot « devis reçus ») : le devis d'une autre entreprise, pris en photo ou déposé en PDF, lu par l'IA
// puis posé face aux prix posés de l'entreprise choisie. Venu d'un chantier, le devis y est relié d'office ; venu d'une fiche
// d'architecte, le retour y ramène. Rien n'est envoyé à personne ; la lecture coûte quelques centimes, sur le plafond du mois.
//
// Lectures : 0 lourde ; le plafond (devis_recus_budget, légère), le titre du chantier s'il y en a un (une ligne).

type Params = { chantier?: string | string[]; depuis?: string | string[] };

export default async function NouveauDevisAComparer({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const chantierId = estUnId(premier(p.chantier)) ? premier(p.chantier) : null;
  const retour = retourDuDepot(premier(p.depuis), chantierId);
  const architecteId = architecteDuDepot(premier(p.depuis));
  if (!(await estAdministrateur())) {
    return (
      <>
        <EnTeteSousPage retour={{ ...retour, arriere: true }} titre="Devis à comparer" />
        <ReserveAuxAdministrateurs className="mx-3 mt-4" />
      </>
    );
  }
  const { supabase } = await requireUser();
  const [entreprises, choix, plafond, chantier, architecte] = await Promise.all([
    getLectureEntreprises(),
    getChoix(),
    lireLePlafond(),
    chantierId ? supabase.from("projects").select("id, title, description, nature, commune").eq("id", chantierId).maybeSingle() : Promise.resolve({ data: null }),
    architecteId ? supabase.from("architects").select("id, name").eq("id", architecteId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const actives = entreprises.actives.map((e) => ({ id: e.id, nom: nomCourt({ name: e.name, short_name: e.short_name }) }));

  return (
    <>
      <EnTeteSousPage retour={{ ...retour, arriere: true }} titre="Devis à comparer" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Comparer un devis</h1>
        <p className="mt-1.5 text-courant text-encre-2">Le devis d&apos;une autre entreprise : on le lit, puis on le pose face à vos prix, ligne par ligne.</p>
      </div>
      <DepotDuDevis
        entreprises={actives}
        entrepriseDepart={choix && actives.some((e) => e.id === choix.id) ? choix.id : (actives[0]?.id ?? null)}
        chantier={chantier.data ? { id: chantier.data.id, titre: displayHeading(chantier.data, { fallback: "Chantier", max: 90 }) } : null}
        architecte={architecte.data ? { id: architecte.data.id, nom: architecte.data.name } : null}
        resteUsd={"error" in plafond ? null : plafond.resteUsd}
      />
    </>
  );
}
