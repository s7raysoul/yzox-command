import { OUTCOME_CODES, formatChf, lireMontantChf } from "./outcomes";

// « C'est signé » sur une lettre partie, sans devis (lot 8, point 7 ; décision du patron du 17.11.2026), module pur : le montant
// (facultatif, comme dans l'ancien suivi : readOutcomeForm), la phrase, et ce qu'il faut remettre pour « Annuler ».

/**
 * Ce qu'il y avait avant « C'est signé » : « Annuler » le remet tel quel — le résultat, le montant, la relance, la date, les deux
 * jalons des statistiques (replied_at, quoted_at : « C'est signé » les pose s'ils manquaient), les relances proposées écartées
 * avec la signature (remises à valider), et si une deuxième lettre en préparation a été annulée par la signature (elle ne
 * revient pas : « Annuler » le dit).
 */
export type AvantSigne = {
  outcome: string | null;
  outcome_amount: number | null;
  next_action_on: string | null;
  outcome_updated_at: string | null;
  replied_at?: string | null;
  quoted_at?: string | null;
  relancesEcartees?: string[];
  /** Les relances par e-mail proposées avant la signature (la base les retire avec elle : « Annuler » le dit). */
  relancesProposees?: number;
  deuxiemeAnnulee?: boolean;
};

/** Le montant saisi (CHF HT) : vide, null ; illisible ou négatif, une erreur en mots. */
export function lireMontantSigne(texte: string | null | undefined): { montant: number | null } | { error: string } {
  return lireMontantChf(texte, "24'500");
}

/** Le refus de « C'est signé » quand l'entreprise a un devis sur ce chantier : le gain se note sur le devis (compté une fois). */
export const SIGNE_SUR_LE_DEVIS = "Un devis existe pour cette entreprise sur ce chantier : notez « Signé » sur le devis.";

/**
 * Un devis encore vivant (à finir, envoyé, signé) : tout devis qui n'est ni perdu ni abandonné (un abandon le note « perdu »).
 * La même règle pour l'écran et pour le refus du serveur (signe-serveur.ts).
 */
export const devisVivant = (q: { outcome?: string | null }) => q.outcome !== "perdu";

/** Le devis encore vivant de l'entreprise sur ce chantier (le premier de la liste), ou undefined : c'est sur lui que se note le gain. */
export const devisVivantDeLEntreprise = <Q extends { company_id: string | null; outcome?: string | null }>(devis: readonly Q[], companyId: string): Q | undefined =>
  devis.find((q) => q.company_id === companyId && devisVivant(q));

/**
 * Pour l'écran : l'entreprise a-t-elle un devis encore vivant sur ce chantier (alors « C'est signé » n'est pas proposé sur la
 * lettre : le gain se note sur le devis) ? Tous ses devis perdus ou abandonnés : « C'est signé » est permis sur la lettre (les
 * statistiques ne l'écartent que devant un devis gagné : un seul gain compté).
 */
export const aUnDevisSurCeChantier = (devis: readonly { company_id: string | null; outcome?: string | null }[], companyId: string) => devisVivantDeLEntreprise(devis, companyId) !== undefined;

/** « Signé, CHF 24'500.00 HT », ou « Signé » sans montant. */
export function phraseSigne(montant: number | null): string {
  return montant != null ? `Signé, ${formatChf(Number(montant))} HT` : "Signé";
}

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'état d'avant renvoyé par l'écran pour « Annuler », vérifié : null s'il est illisible (rien n'est alors remis). */
export function lireAvantSigne(v: unknown): AvantSigne | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const outcome = o.outcome === null ? null : typeof o.outcome === "string" && OUTCOME_CODES.includes(o.outcome) && o.outcome !== "gagne" ? o.outcome : undefined;
  const montant = o.outcome_amount === null ? null : typeof o.outcome_amount === "number" && o.outcome_amount >= 0 ? o.outcome_amount : undefined;
  const relance = o.next_action_on === null ? null : typeof o.next_action_on === "string" && JOUR.test(o.next_action_on) ? o.next_action_on : undefined;
  const date = o.outcome_updated_at === null ? null : typeof o.outcome_updated_at === "string" && INSTANT.test(o.outcome_updated_at) ? o.outcome_updated_at : undefined;
  if (outcome === undefined || montant === undefined || relance === undefined || date === undefined) return null;
  const instant = (x: unknown) => (x === null ? null : typeof x === "string" && INSTANT.test(x) ? x : undefined);
  // Les champs ajoutés (relecture du lot) : absents, rien n'est remis pour eux ; présents mais illisibles, rien n'est remis du tout.
  const repondu = "replied_at" in o ? instant(o.replied_at) : null;
  const devis = "quoted_at" in o ? instant(o.quoted_at) : null;
  const ecartees = !("relancesEcartees" in o) ? [] : Array.isArray(o.relancesEcartees) && o.relancesEcartees.every((x) => typeof x === "string" && UUID.test(x)) ? (o.relancesEcartees as string[]) : undefined;
  if (repondu === undefined || devis === undefined || ecartees === undefined) return null;
  return {
    outcome,
    outcome_amount: montant,
    next_action_on: relance,
    outcome_updated_at: date,
    ...("replied_at" in o ? { replied_at: repondu } : {}),
    ...("quoted_at" in o ? { quoted_at: devis } : {}),
    relancesEcartees: ecartees,
    relancesProposees: typeof o.relancesProposees === "number" && Number.isInteger(o.relancesProposees) && o.relancesProposees >= 0 && o.relancesProposees <= 10 ? o.relancesProposees : 0,
    deuxiemeAnnulee: o.deuxiemeAnnulee === true,
  };
}
