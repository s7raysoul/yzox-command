import type { Metadata } from "next";
import { lireChiffresDuJour } from "@/chantiers/lecture";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { Decisions, type EntrepriseCourte } from "../../_decisions/decisions";
import { lireLeTour } from "../../_tour/tour-du-jour";
import { EcranTour } from "./ecran-tour";

// « Faire le tour » (lot 6, maquette D, captures d-tel-4*) : les décisions les plus pressées du jour, une à la fois, douze au
// plus, pour l'entreprise de l'appareil (ou toutes), choisies et rangées par la base (tour_du_jour, lireLeTour) ; le bouton de
// l'accueil lit son total. Les gestes sont ceux du module des décisions (<Decisions>, useDecisions) : une décision par
// entreprise, « Annuler » après chaque geste, rien d'automatique.

export const metadata: Metadata = { title: "Faire le tour" };

export default async function TourPage() {
  const { supabase } = await requireUser();
  const [choix, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);
  const actives = lecture.lu ? lecture.actives : [];
  const entreprises: EntrepriseCourte[] = actives.map((e) => ({ id: e.id, court: nomCourt({ name: e.name, short_name: e.short_name }), nom: e.name, material: e.material }));
  const choisie = choix ? (entreprises.find((e) => e.id === choix.id)?.court ?? null) : null;
  const pour = choix ? [choix.id] : null;
  // Deux lectures en même temps : le tour (la base) et les nombres du jour (le Nouveau qui reste, dit à la fin).
  const [tour, chiffres] =
    actives.length > 0
      ? await Promise.all([
          lireLeTour(supabase, pour).catch((error: unknown) => {
            console.error("Faire le tour : lecture du tour", error);
            return null;
          }),
          lireChiffresDuJour(supabase, { entreprises: pour }).catch((error: unknown) => {
            console.error("Faire le tour : nombres du jour", error);
            return null;
          }),
        ])
      : [null, null];
  const jour = tour?.jour ?? "";

  return (
    <Decisions key={choix?.id ?? "toutes"} jour={jour} entreprises={entreprises} entrepriseChoisie={choisie} idEntrepriseChoisie={choix?.id ?? null} modeTour>
      <EcranTour
        // Remonté pour chaque jour et chaque choix d'entreprises : le tour se recompose (et les passées du jour aussi).
        key={`${jour}:${choix?.id ?? "toutes"}`}
        jour={jour}
        choix={choix?.id ?? null}
        lignes={tour?.lignes ?? []}
        encore={tour?.encore ?? []}
        total={tour?.total ?? 0}
        malNotes={tour?.malNotes ?? null}
        // Les nombres de la phrase du matin : les chantiers à trier, les appels d'offres à décider (relus après chaque geste).
        reste={chiffres ? { aTrier: chiffres.aTrier, offres: chiffres.offresADecider } : null}
        entreprises={entreprises}
        lu={Boolean(tour)}
      />
    </Decisions>
  );
}
