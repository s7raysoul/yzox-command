import type { Metadata } from "next";
import { lireAujourdhui } from "@/chantiers/lecture";
import { choisirLeTour, TOUR_LECTURE } from "@/chantiers/tour";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { Decisions, type EntrepriseCourte } from "../../_decisions/decisions";
import { resteADecider } from "../../_decisions/regle";
import { EcranTour } from "./ecran-tour";

// « Faire le tour » (lot 6, maquette D, captures d-tel-4*) : les décisions les plus pressées du jour, une à la fois, douze au
// plus, pour l'entreprise de l'appareil (ou toutes). La même lecture que l'accueil (lireAujourdhui, TOUR_LECTURE Nouveau) et
// le même choix (choisirLeTour) : le nombre du bouton de l'accueil est celui du tour. Les gestes sont ceux du module des
// décisions (<Decisions>, useDecisions) : une décision par entreprise, « Annuler » après chaque geste, rien d'automatique.

export const metadata: Metadata = { title: "Faire le tour" };

export default async function TourPage() {
  const { supabase } = await requireUser();
  const [choix, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);
  const actives = lecture.lu ? lecture.actives : [];
  const rail = actives.length > 0 ? await lireAujourdhui(supabase, choix ? [choix.id] : null, TOUR_LECTURE).catch(() => null) : null;
  const entreprises: EntrepriseCourte[] = actives.map((e) => ({ id: e.id, court: nomCourt({ name: e.name, short_name: e.short_name }), nom: e.name, material: e.material }));
  const connues = new Set(entreprises.map((e) => e.id));
  const choisie = choix ? (entreprises.find((e) => e.id === choix.id)?.court ?? null) : null;
  const decidable = (l: Parameters<typeof resteADecider>[0]) => resteADecider(l, connues, choix?.id ?? null);
  const jour = rail?.jour ?? "";
  const tour = rail ? choisirLeTour(rail.lignes, { jour, decidable }) : [];
  // Ce qui reste à décider dans la même lecture (sans plafond) : une décision prise ailleurs entre-temps se saute.
  const encore = rail ? choisirLeTour(rail.lignes, { jour, decidable, max: Number.POSITIVE_INFINITY }).map((d) => d.ligne.cle) : [];

  return (
    <Decisions key={choix?.id ?? "toutes"} jour={jour} entreprises={entreprises} entrepriseChoisie={choisie} idEntrepriseChoisie={choix?.id ?? null}>
      <EcranTour
        jour={jour}
        tour={tour}
        encore={encore}
        // Le nombre de Nouveau, celui de la phrase du matin et de la carte « À trier » (relu après chaque geste).
        reste={rail ? rail.chiffres.offresADecider + rail.chiffres.aTrier : null}
        entreprises={entreprises}
        lu={Boolean(rail)}
      />
    </Decisions>
  );
}
