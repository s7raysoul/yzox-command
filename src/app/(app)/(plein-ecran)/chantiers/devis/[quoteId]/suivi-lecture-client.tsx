"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { suivreLaLecture } from "@/app/(app)/_devis/actions";
import { DevisDisparu } from "./lecture-vue";
import { etatSuivi, SuiviDeLecture, tourDuServeur } from "./suivi-lecture";

/**
 * Pendant la lecture des plans : la page interroge le serveur (suivreLaLecture) à un rythme qui ralentit (4 s, puis jusqu'à
 * 20 s), jamais quand l'onglet est caché, et se relit une seule fois quand la lecture finit, échoue ou est arrêtée ailleurs.
 * Si le devis a été supprimé entre-temps, le suivi s'arrête et le dit, avec le retour à la liste.
 */
export function SuiviLecture({ quoteId, preparation = false }: { quoteId: string; preparation?: boolean }) {
  const router = useRouter();
  const [disparu, setDisparu] = useState(false);
  useEffect(() => {
    const suivi = new SuiviDeLecture({
      // Pendant la préparation, le passage à la lecture relit la page (titre et phrase changent).
      montre: etatSuivi("en_cours", preparation),
      lire: async () => tourDuServeur(await suivreLaLecture(quoteId)),
      cache: () => document.visibilityState === "hidden",
      surChangement: () => router.refresh(),
      surDisparition: () => setDisparu(true),
    });
    suivi.demarrer();
    const visible = () => {
      if (document.visibilityState !== "hidden") suivi.reprendre();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      suivi.arreter();
      document.removeEventListener("visibilitychange", visible);
    };
  }, [quoteId, preparation, router]);
  return <DevisDisparu visible={disparu} />;
}
