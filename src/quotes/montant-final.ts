// Le montant final HT du suivi (quotes.outcome_amount) d'un devis pas signé en ligne. Posé à l'envoi avec le total de la
// version envoyée, il suit ce total à chaque nouvel envoi tant que le patron ne l'a pas saisi lui-même ; une saisie à la main
// est gardée. Sans colonne de plus, la saisie à la main se reconnaît ainsi : le montant n'est ni vide ni égal au total du
// dernier envoi gardé dans le journal (quote_envois.total). Le même montant réenregistré tel quel par le Suivi reste « suivi ».

const arrondi = (v: number) => Math.round(v * 100) / 100;

/**
 * Le montant a-t-il été saisi à la main ? `dernierEnvoye` : le total du dernier envoi du journal ; undefined : le devis n'est
 * jamais parti (le montant suit) ; null : parti, mais le total de cet envoi n'est pas connu (on garde, on ne devine pas).
 */
export function montantSaisiALaMain(actuel: number | string | null, dernierEnvoye: number | string | null | undefined): boolean {
  if (actuel === null || actuel === "") return false;
  if (dernierEnvoye === undefined) return false;
  if (dernierEnvoye === null) return true;
  return arrondi(Number(actuel)) !== arrondi(Number(dernierEnvoye));
}

/** Le montant à poser avec un nouvel envoi : le total de la version qui part, sauf une saisie à la main (gardée). */
export function montantApresEnvoi(actuel: number | string | null, dernierEnvoye: number | string | null | undefined, totalEnvoye: number | null): number | null {
  return montantSaisiALaMain(actuel, dernierEnvoye) ? Number(actuel) : totalEnvoye;
}
