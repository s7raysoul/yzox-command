import type { ResultatAppel } from "@/offers/appel";

// Les quatre résultats d'un appel tels que l'écran « La lettre » les propose : la même liste et les mêmes mots que
// src/offers/appel.ts (RESULTATS_APPEL, LIBELLES_RESULTAT), repris ici pour ne pas charger ce module serveur dans le
// navigateur. Un test vérifie que les deux listes restent identiques.

export const RESULTATS_APPEL_ECRAN: readonly ResultatAppel[] = ["repondu", "messagerie", "pas_joint", "rappeler", "pas_interesse"];

export const LIBELLES_APPEL_ECRAN: Record<ResultatAppel, string> = {
  repondu: "Il a répondu",
  messagerie: "Messagerie",
  pas_joint: "Personne n'a répondu",
  rappeler: "Rappeler le…",
  pas_interesse: "Pas intéressé",
};

/** Un jour proposé qui tombe un samedi ou un dimanche avance au lundi : la même règle que le serveur (auJourOuvrable). */
export function jourOuvrable(jour: string): string {
  const d = new Date(`${jour}T12:00:00Z`);
  const j = d.getUTCDay();
  if (j !== 6 && j !== 0) return jour;
  d.setUTCDate(d.getUTCDate() + (j === 6 ? 2 : 1));
  return d.toISOString().slice(0, 10);
}
