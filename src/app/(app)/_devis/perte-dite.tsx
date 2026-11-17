"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useMessage } from "@/kit/message";
import { lireLaPerte } from "./perte";

/** Dit, sur la page où l'on arrive, qu'un changement du devis quitté n'a pas pu être enregistré (perte.ts), avec « Voir ». */
export function PerteDite() {
  const chemin = usePathname();
  const montrer = useMessage();
  useEffect(() => {
    // Le mot peut arriver un instant après le départ (l'enregistrement finit sur la page suivante) : lu aussi peu après.
    const dire = () => {
      const perte = lireLaPerte(typeof window === "undefined" ? null : window.sessionStorage);
      if (perte) montrer(perte.texte, { voir: perte.voir, duree: 12000 });
    };
    dire();
    const t = window.setTimeout(dire, 2500);
    return () => window.clearTimeout(t);
  }, [chemin, montrer]);
  return null;
}
