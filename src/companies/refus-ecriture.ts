// Le refus d'une écriture de la fiche ou de la carte d'une entreprise (module pur). Changer ses métiers, cantons, rayon, base,
// tailles de chantier, « appels d'offres publics », ou la réactiver recalcule toutes ses notes dans la même écriture (notes en
// table, 20261117557000) : environ 1,2 s. Rarement, une autre écriture en face fait dépasser l'attente ou crée un
// interblocage : la base annule tout, l'enregistrement peut se refaire tel quel.

/** La phrase de ce refus : rien n'a été écrit (l'écriture est annulée en entier), on peut réessayer sans dommage. */
export const ENREGISTREMENT_PAS_ABOUTI = "L'enregistrement n'a pas abouti : réessayez. Rien n'a été modifié.";

// 57014 : délai dépassé (statement_timeout) ; 55P03 : verrou pas obtenu à temps ; 40P01 : interblocage ; 40001 : écritures
// croisées (sérialisation).
const ATTENTE_OU_CROISEMENT = new Set(["57014", "55P03", "40P01", "40001"]);

/** La phrase d'un refus d'écriture : attente dépassée ou interblocage, la phrase simple ; sinon celle de l'écran (autre). */
export function refusDeLEcriture(error: { code?: string | null } | null | undefined, autre: string): string {
  return error?.code && ATTENTE_OU_CROISEMENT.has(error.code) ? ENREGISTREMENT_PAS_ABOUTI : autre;
}
