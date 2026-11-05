// Avancement d'une affaire du Suivi en cases : un envoi (prise de contact, offre) en a 5 (Envoyé, Réponse, Visite, Devis,
// Signé) ; un devis sur plans 3 (Devis envoyé, Réponse, Signé) : 4 cases pleines dès l'envoi d'un devis se liraient « presque
// signé ».

export type AvancementEtat = "en_cours" | "signe" | "perdu";
export type AvancementAffaire = { cases: 3 | 5; franchies: 0 | 1 | 2 | 3 | 4 | 5; etat: AvancementEtat; label: string };

const ENVOI: Record<string, Omit<AvancementAffaire, "cases">> = {
  en_attente: { franchies: 1, etat: "en_cours", label: "Envoyé" },
  reponse: { franchies: 2, etat: "en_cours", label: "Réponse reçue" },
  visite: { franchies: 3, etat: "en_cours", label: "Visite" },
  devis: { franchies: 4, etat: "en_cours", label: "Devis envoyé" },
  gagne: { franchies: 5, etat: "signe", label: "Gagné" },
  perdu: { franchies: 5, etat: "perdu", label: "Perdu" },
};

// Devis sur plans : « Devis envoyé » est le point de départ (le devis part de chez nous), une visite est encore une réponse.
const DEVIS: Record<string, Omit<AvancementAffaire, "cases">> = {
  en_attente: { franchies: 1, etat: "en_cours", label: "Devis envoyé" },
  reponse: { franchies: 2, etat: "en_cours", label: "Réponse reçue" },
  visite: { franchies: 2, etat: "en_cours", label: "Visite" },
  devis: { franchies: 1, etat: "en_cours", label: "Devis envoyé" },
  gagne: { franchies: 3, etat: "signe", label: "Signé" },
  perdu: { franchies: 3, etat: "perdu", label: "Perdu" },
};

/** Cases franchies et libellé d'une affaire selon sa suite (outcome) ; nulle ou inconnue : la première étape. */
export function avancementDe(outcome: string | null, kind: "devis" | "envoi"): AvancementAffaire {
  const table = kind === "devis" ? DEVIS : ENVOI;
  return { cases: kind === "devis" ? 3 : 5, ...(table[outcome ?? "en_attente"] ?? table.en_attente) };
}
