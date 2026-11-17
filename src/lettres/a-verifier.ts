// « À vérifier » (module pur) : les notes de l'analyse, montrées au patron sur l'écran de la lettre et sur celui de l'offre.
// Elles ne partent jamais (ni dans l'e-mail, ni dans le Word) : elles viennent de content.internal_notes et content.missing_info,
// que ni outgoingEmail ni buildOfferDocx ne lisent.

/**
 * Une note qui demande une information de l'entreprise (ses coordonnées, son signataire, sa raison sociale) : elle se complète
 * sur la carte de l'entreprise (l'ancien encadré « À compléter » menait à sa fiche). Une note sur le destinataire, non.
 */
export function vientDeLaCarte(note: string): boolean {
  const n = note.toLowerCase();
  if (/destinataire|architecte|bureau|ma[iî]tre d'ouvrage|requ[ée]rant|adjudicateur/.test(n)) return false;
  return /t[ée]l[ée]phone|e-?mail|courriel|signataire|qui signe|fonction|localit[ée]|raison sociale|coordonn[ée]es|adresse de l'entreprise|fiche de l'entreprise|carte de l'entreprise|\bide\b|site (web|internet)/.test(n);
}
