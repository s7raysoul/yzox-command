"use client";

import { useEffect, useState } from "react";
import { lireLeMateriel } from "@/achats/poste-materiel-actions";
import type { ArticleVu } from "@/achats/poste-materiel";

// Les articles payés, lus une fois pour tout l'écran (lot « poste-materiel ») : la ligne « Matériel » de chaque poste sans
// prix, la recherche du matériel et les autres postes du même écran s'en servent sans relire. Une seule lecture légère
// (prix_achat_articles), partie seulement quand un poste sans prix qui nomme un matériel est sous les yeux ; gardée cinq
// minutes, puis relue au besoin. Rien n'est lu à l'ouverture d'un devis ou d'une offre.

export type Materiels = { sorte: "attente" } | { sorte: "erreur"; message: string } | { sorte: "pret"; articles: ArticleVu[]; aujourdhui: string };

const GARDE_MS = 5 * 60_000;
let enCache: { depuis: number; promesse: Promise<Materiels> } | null = null;

function charger(): Promise<Materiels> {
  if (enCache && Date.now() - enCache.depuis < GARDE_MS) return enCache.promesse;
  const promesse = lireLeMateriel()
    .then((r): Materiels => ("error" in r ? { sorte: "erreur", message: r.error } : { sorte: "pret", articles: r.articles, aujourdhui: r.aujourdhui }))
    .catch((): Materiels => ({ sorte: "erreur", message: "Pas de réseau : les prix d'achat ne se lisent pas. Vous pouvez taper votre prix." }));
  enCache = { depuis: Date.now(), promesse };
  // Une erreur ne reste pas en cache : la prochaine demande relit.
  void promesse.then((m) => {
    if (m.sorte === "erreur" && enCache?.promesse === promesse) enCache = null;
  });
  return promesse;
}

/** Les articles payés, lus seulement quand `actif` (un poste sans prix qui nomme un matériel est montré). */
export function useMateriels(actif: boolean): Materiels {
  const [etat, setEtat] = useState<Materiels>({ sorte: "attente" });
  useEffect(() => {
    if (!actif || etat.sorte !== "attente") return;
    let vivant = true;
    void charger().then((m) => {
      if (vivant) setEtat(m);
    });
    return () => {
      vivant = false;
    };
  }, [actif, etat.sorte]);
  return etat;
}
