import type { PropositionEnvoi } from "@/quotes/proposition-envoi";

// L'e-mail du devis, proposé à chaque ouverture du panneau d'envoi (lot 5, relecture B2) : relu dans la base à ce moment-là
// (proposerLEnvoi : montant, titre, destinataire du moment, jamais ceux de l'ouverture de la page). Module pur, testé.

export type SaisieEmail = { a: string; objet: string; message: string };
export type Proposition = SaisieEmail & { montant: number };

/** La proposition relue par le serveur, dans la forme du formulaire. */
export function depuisLaProposition(p: PropositionEnvoi): Proposition {
  return { a: p.destinataire, objet: p.objet, message: p.message, montant: p.montantTTC };
}

export const MONTANT_CHANGE = "Le montant a changé : le message proposé a été refait.";
/** Le montant n'a pas bougé, mais le titre ou les options du devis, que le message proposé reprend. */
export const DEVIS_CHANGE = "Le titre ou les options du devis ont changé : le message proposé a été refait.";

/**
 * Ce que le panneau montre à son ouverture. Première ouverture : la proposition. Ensuite : ce que le patron avait tapé est
 * gardé tant que la proposition n'a pas changé ; si elle a changé (le montant, ou seulement le titre ou la ligne des options
 * qu'elle reprend), un message retouché est refait, et on le lui dit, plutôt que de garder un texte faux ; un message non
 * retouché suit toujours la proposition. Un destinataire tapé à la main est gardé.
 */
export function remplirLEmail(avant: { propose: Proposition; saisi: SaisieEmail } | null, nouveau: Proposition): { saisi: SaisieEmail; avis: string | null } {
  const neuf = { a: nouveau.a, objet: nouveau.objet, message: nouveau.message };
  if (!avant) return { saisi: neuf, avis: null };
  const a = avant.saisi.a.trim() && avant.saisi.a.trim() !== avant.propose.a.trim() ? avant.saisi.a : nouveau.a;
  const retouche = avant.saisi.message !== avant.propose.message || avant.saisi.objet !== avant.propose.objet;
  if (!retouche) return { saisi: { ...neuf, a }, avis: null };
  if (avant.propose.montant !== nouveau.montant) return { saisi: { ...neuf, a }, avis: MONTANT_CHANGE };
  if (avant.propose.objet !== nouveau.objet || avant.propose.message !== nouveau.message) return { saisi: { ...neuf, a }, avis: DEVIS_CHANGE };
  return { saisi: { ...avant.saisi, a }, avis: null };
}
