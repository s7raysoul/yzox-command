"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { suivreLaLecture } from "@/app/(app)/_devis/actions";
import { SuiviDeLecture } from "./suivi-lecture";

/**
 * Pendant la lecture des plans : la page interroge le serveur (suivreLaLecture) à un rythme qui ralentit (4 s, puis jusqu'à
 * 20 s), jamais quand l'onglet est caché, et se relit une seule fois quand la lecture finit, échoue ou est arrêtée ailleurs.
 */
export function SuiviLecture({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  useEffect(() => {
    const suivi = new SuiviDeLecture({
      montre: "en_cours",
      lire: async () => (await suivreLaLecture(quoteId)).lecture?.etat ?? null,
      cache: () => document.visibilityState === "hidden",
      surChangement: () => router.refresh(),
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
  }, [quoteId, router]);
  return null;
}
