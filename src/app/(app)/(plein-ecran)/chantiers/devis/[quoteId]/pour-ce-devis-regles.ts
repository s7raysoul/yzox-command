// Les règles de fermeture de la feuille « Pour ce devis » (lot 5, relecture finale), sans React : testées seules. Dans une
// feuille qui enregistre, refermer enregistre ; après un refus, ✕ ne garde pas la saisie refusée, et la page le dit.

/** Refermée sans garder une saisie que le serveur vient de refuser : la page le dit (rien ne se perd en silence). */
export const NON_GARDES = "Changements non gardés : le devis reste comme avant.";

/**
 * Ce que fait la fermeture de la feuille (✕, Échap, le voile) : rien de tapé, elle se ferme ; une saisie que le serveur vient
 * de refuser, telle quelle, elle se ferme sans la garder (et la page le dit) ; sinon, elle enregistre, comme le reste de la page.
 */
export function aLaFermeture(o: { change: boolean; refusee: boolean }): "fermer" | "fermer_sans_garder" | "enregistrer" {
  if (!o.change) return "fermer";
  return o.refusee ? "fermer_sans_garder" : "enregistrer";
}

/** Le refus ne vaut que pour la saisie refusée : dès qu'un champ change, il s'efface (et ✕ redevient « enregistrer »). */
export function refusAffiche(refus: { texte: string; saisie: string } | null, saisie: string): string | null {
  return refus && refus.saisie === saisie ? refus.texte : null;
}
