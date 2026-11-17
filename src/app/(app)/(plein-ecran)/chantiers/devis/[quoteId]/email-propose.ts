import { quoteEmail } from "@/quotes/email";

// L'e-mail du devis, proposé à chaque ouverture du panneau d'envoi (lot 5, relecture B2) : le montant, le titre et l'adresse
// du moment (jamais ceux de l'ouverture de la page). Module pur, testé.

export type SignatureEntreprise = {
  signature: string | null;
  signatory_name: string | null;
  signatory_role: string | null;
  legal_name: string | null;
  name: string;
  phone: string | null;
  website: string | null;
};

export type SaisieEmail = { a: string; objet: string; message: string };
export type Proposition = SaisieEmail & { montant: number };

/** La proposition du moment : destinataire (e-mail du client tel qu'il est maintenant), objet et message avec le montant TTC. */
export function propositionDEmail(o: { numero: string; titre: string; totalTTC: number; options: number; emailClient: string; entreprise: SignatureEntreprise }): Proposition {
  const e = quoteEmail({ number: o.numero, title: o.titre }, o.entreprise, { gross: o.totalTTC, options: o.options });
  return { a: o.emailClient.trim(), objet: e.subject, message: e.body, montant: o.totalTTC };
}

export const MONTANT_CHANGE = "Le montant a changé : le message proposé a été refait.";

/**
 * Ce que le panneau montre à son ouverture. Première ouverture : la proposition. Ensuite : ce que le patron avait tapé est
 * gardé tant que le devis n'a pas changé de montant ; si le montant a changé, un message retouché est refait (et on le lui
 * dit, plutôt que de garder un texte faux) ; un message non retouché suit toujours la proposition. Un destinataire tapé à la
 * main est gardé.
 */
export function remplirLEmail(avant: { propose: Proposition; saisi: SaisieEmail } | null, nouveau: Proposition): { saisi: SaisieEmail; avis: string | null } {
  const neuf = { a: nouveau.a, objet: nouveau.objet, message: nouveau.message };
  if (!avant) return { saisi: neuf, avis: null };
  const a = avant.saisi.a.trim() && avant.saisi.a.trim() !== avant.propose.a.trim() ? avant.saisi.a : nouveau.a;
  const retouche = avant.saisi.message !== avant.propose.message || avant.saisi.objet !== avant.propose.objet;
  if (!retouche) return { saisi: { ...neuf, a }, avis: null };
  if (avant.propose.montant !== nouveau.montant) return { saisi: { ...neuf, a }, avis: MONTANT_CHANGE };
  return { saisi: { ...avant.saisi, a }, avis: null };
}
