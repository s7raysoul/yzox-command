import { OUTCOME_CODES, formatChf, parseChf } from "./outcomes";

// « C'est signé » sur une lettre partie, sans devis (lot 8, point 7 ; décision du patron du 17.11.2026), module pur : le montant
// (facultatif, comme dans l'ancien suivi : readOutcomeForm), la phrase, et ce qu'il faut remettre pour « Annuler ».

/** Ce qu'il y avait avant « C'est signé » : « Annuler » le remet tel quel. */
export type AvantSigne = { outcome: string | null; outcome_amount: number | null; next_action_on: string | null; outcome_updated_at: string | null };

/** Le montant saisi (CHF HT) : vide, null ; illisible ou négatif, une erreur en mots. */
export function lireMontantSigne(texte: string | null | undefined): { montant: number | null } | { error: string } {
  const m = parseChf(texte ?? "");
  if (m !== null && (Number.isNaN(m) || m < 0)) return { error: "Montant illisible : indiquez un nombre en CHF, par exemple 24'500." };
  return { montant: m };
}

/** « Signé, CHF 24'500 HT », ou « Signé » sans montant. */
export function phraseSigne(montant: number | null): string {
  return montant != null ? `Signé, ${formatChf(Number(montant))} HT` : "Signé";
}

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T/;

/** L'état d'avant renvoyé par l'écran pour « Annuler », vérifié : null s'il est illisible (rien n'est alors remis). */
export function lireAvantSigne(v: unknown): AvantSigne | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const outcome = o.outcome === null ? null : typeof o.outcome === "string" && OUTCOME_CODES.includes(o.outcome) && o.outcome !== "gagne" ? o.outcome : undefined;
  const montant = o.outcome_amount === null ? null : typeof o.outcome_amount === "number" && o.outcome_amount >= 0 ? o.outcome_amount : undefined;
  const relance = o.next_action_on === null ? null : typeof o.next_action_on === "string" && JOUR.test(o.next_action_on) ? o.next_action_on : undefined;
  const date = o.outcome_updated_at === null ? null : typeof o.outcome_updated_at === "string" && INSTANT.test(o.outcome_updated_at) ? o.outcome_updated_at : undefined;
  if (outcome === undefined || montant === undefined || relance === undefined || date === undefined) return null;
  return { outcome, outcome_amount: montant, next_action_on: relance, outcome_updated_at: date };
}
